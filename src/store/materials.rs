use std::collections::HashSet;

use super::{Store, StoreError, now};
use crate::domain::Material;

impl Store {
    /// Las materias agotadas, por su nombre corto.
    pub async fn sold_out(&self) -> Result<HashSet<String>, StoreError> {
        let slugs: Vec<String> = sqlx::query_scalar("SELECT material FROM sold_out").fetch_all(&self.pool).await?;
        Ok(slugs.into_iter().collect())
    }

    /// Marca una materia como agotada o vuelve a ofrecerla. Repetirlo no cambia nada.
    pub async fn set_sold_out(&self, material: &Material, sold_out: bool) -> Result<(), StoreError> {
        let query = if sold_out {
            sqlx::query("INSERT INTO sold_out (material, since) VALUES (?, ?) ON CONFLICT (material) DO NOTHING")
                .bind(material.slug)
                .bind(now())
        } else {
            sqlx::query("DELETE FROM sold_out WHERE material = ?").bind(material.slug)
        };
        query.execute(&self.pool).await?;
        Ok(())
    }
}
