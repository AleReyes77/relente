use sqlx::{Row, sqlite::SqliteRow};

use super::{SavedFormula, Store, StoreError, is_unique_violation, now, random_code};
use crate::domain::{Order, OrderStatus, Plan, order::Delivery};

const COLUMNS: &str = "SELECT o.number, o.formula_code, f.name AS formula_name, o.plan, o.total_cents,
    o.customer, o.email, o.address, o.city, o.country, o.status, o.created_at
    FROM orders o JOIN formulas f ON f.code = o.formula_code";

impl Store {
    /// Guarda un pedido. Repetir la misma `idempotency_key` devuelve el original.
    pub async fn place_order(
        &self,
        formula: &SavedFormula,
        plan: Plan,
        delivery: &Delivery,
        idempotency_key: &str,
    ) -> Result<Order, StoreError> {
        let total = plan.total_cents(formula.formula.price_cents());
        for _ in 0..4 {
            let inserted = sqlx::query(
                "INSERT INTO orders (number, formula_code, plan, total_cents, customer, email,
                    address, city, country, idempotency_key, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (idempotency_key) DO NOTHING",
            )
            .bind(format!("RL-{}", random_code(6)))
            .bind(&formula.code)
            .bind(plan.as_str())
            .bind(total)
            .bind(&delivery.customer)
            .bind(&delivery.email)
            .bind(&delivery.address)
            .bind(&delivery.city)
            .bind(&delivery.country)
            .bind(idempotency_key)
            .bind(now())
            .execute(&self.pool)
            .await;
            match inserted {
                Ok(_) => return self.order_by_key(idempotency_key).await,
                Err(error) if is_unique_violation(&error) => {} // número repetido: otro intento
                Err(error) => return Err(error.into()),
            }
        }
        Err(StoreError::Corrupt("no se encontró un número de pedido libre".into()))
    }

    pub async fn recent_orders(&self, limit: u32) -> Result<Vec<Order>, StoreError> {
        sqlx::query(&format!("{COLUMNS} ORDER BY o.created_at DESC, o.rowid DESC LIMIT ?"))
            .bind(limit)
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(Order::try_from)
            .collect()
    }

    pub async fn set_order_status(&self, number: &str, status: OrderStatus) -> Result<(), StoreError> {
        let changed = sqlx::query("UPDATE orders SET status = ? WHERE number = ?")
            .bind(status.as_str())
            .bind(number)
            .execute(&self.pool)
            .await?;
        if changed.rows_affected() == 0 { Err(StoreError::NotFound) } else { Ok(()) }
    }

    async fn order_by_key(&self, key: &str) -> Result<Order, StoreError> {
        let row = sqlx::query(&format!("{COLUMNS} WHERE o.idempotency_key = ?"))
            .bind(key)
            .fetch_optional(&self.pool)
            .await?
            .ok_or(StoreError::NotFound)?;
        Order::try_from(&row)
    }
}

impl TryFrom<&SqliteRow> for Order {
    type Error = StoreError;

    fn try_from(row: &SqliteRow) -> Result<Self, Self::Error> {
        let number: String = row.try_get("number")?;
        let corrupt = |what: &str| StoreError::Corrupt(format!("{what} del pedido {number}"));
        let plan = row.try_get::<&str, _>("plan")?.parse().map_err(|_| corrupt("el plan"))?;
        let status = row.try_get::<&str, _>("status")?.parse().map_err(|_| corrupt("el estado"))?;
        Ok(Self {
            formula_code: row.try_get("formula_code")?,
            formula_name: row.try_get("formula_name")?,
            plan,
            total_cents: row.try_get("total_cents")?,
            delivery: Delivery {
                customer: row.try_get("customer")?,
                email: row.try_get("email")?,
                address: row.try_get("address")?,
                city: row.try_get("city")?,
                country: row.try_get("country")?,
            },
            status,
            created_at: row.try_get("created_at")?,
            number,
        })
    }
}
