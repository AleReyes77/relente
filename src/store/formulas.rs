use serde::{Deserialize, Serialize};
use sqlx::{Row, sqlite::SqliteRow};

use super::{Store, StoreError, is_unique_violation, now, random_code};
use crate::domain::{BottleName, Formula, Size, Strength};

const CODE_LENGTH: usize = 8;

#[derive(Debug, Clone)]
pub struct SavedFormula {
    pub code: String,
    pub name: BottleName,
    pub formula: Formula,
}

/// Forma en que se guardan las dosis: solo la referencia, nunca el precio.
#[derive(Serialize, Deserialize)]
struct StoredDose {
    material: String,
    parts: u8,
}

type HouseFormula = (&'static str, &'static str, &'static [(&'static str, u8)], Strength);

const HOUSE: [HouseFormula; 6] = [
    ("patio-mojado", "Patio mojado", &[("lluvia", 3), ("higo", 2), ("cedro", 2)], Strength::Rocio),
    ("masaya-4-am", "Masaya, 4 a.m.", &[("mandarina", 1), ("humo", 2), ("ceniza", 3)], Strength::Aguacero),
    ("finca", "Finca", &[("lluvia", 1), ("cafe", 3), ("cacao", 2)], Strength::Rocio),
    ("sal-en-la-piel", "Sal en la piel", &[("sal", 3), ("azahar", 2), ("cuero", 1)], Strength::Bruma),
    ("carta-sin-abrir", "Carta sin abrir", &[("rosa", 3), ("cuero", 2), ("humo", 1)], Strength::Aguacero),
    ("casa-de-la-abuela", "Casa de la abuela", &[("mandarina", 2), ("cacao", 3), ("cedro", 1)], Strength::Rocio),
];

impl Store {
    pub async fn save_formula(&self, name: BottleName, formula: Formula) -> Result<SavedFormula, StoreError> {
        // 31^8 códigos: un choque es rarísimo, pero reintentar cuesta poco.
        for _ in 0..4 {
            let code = random_code(CODE_LENGTH);
            match self.insert_formula(&code, &name, &formula, false).await {
                Ok(()) => return Ok(SavedFormula { code, name, formula }),
                Err(error) if is_unique_violation(&error) => {}
                Err(error) => return Err(error.into()),
            }
        }
        Err(StoreError::Corrupt("no se encontró un código libre".into()))
    }

    pub async fn formula(&self, code: &str) -> Result<SavedFormula, StoreError> {
        let row = sqlx::query("SELECT code, name, doses, strength, size_ml FROM formulas WHERE code = ?")
            .bind(code)
            .fetch_optional(&self.pool)
            .await?
            .ok_or(StoreError::NotFound)?;
        SavedFormula::try_from(&row)
    }

    pub async fn house_formulas(&self) -> Result<Vec<SavedFormula>, StoreError> {
        sqlx::query("SELECT code, name, doses, strength, size_ml FROM formulas WHERE house = 1 ORDER BY rowid")
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(SavedFormula::try_from)
            .collect()
    }

    pub(super) async fn seed_house_formulas(&self) -> anyhow::Result<()> {
        for (code, name, doses, strength) in HOUSE {
            let formula = Formula::new(doses.iter().copied(), strength, Size::Ml50)?;
            self.insert_formula(code, &name.parse()?, &formula, true).await?;
        }
        Ok(())
    }

    async fn insert_formula(
        &self,
        code: &str,
        name: &BottleName,
        formula: &Formula,
        house: bool,
    ) -> Result<(), sqlx::Error> {
        let doses: Vec<_> = formula
            .doses()
            .iter()
            .map(|dose| StoredDose { material: dose.material.slug.to_owned(), parts: dose.parts })
            .collect();
        let doses = serde_json::to_string(&doses).map_err(|error| sqlx::Error::Encode(error.into()))?;
        // Las de la casa se actualizan en cada arranque; las del público, nunca.
        let sql = if house {
            "INSERT INTO formulas (code, name, doses, strength, size_ml, house, created_at)
             VALUES (?, ?, ?, ?, ?, 1, ?)
             ON CONFLICT (code) DO UPDATE
             SET name = excluded.name, doses = excluded.doses, strength = excluded.strength"
        } else {
            "INSERT INTO formulas (code, name, doses, strength, size_ml, house, created_at)
             VALUES (?, ?, ?, ?, ?, 0, ?)"
        };
        sqlx::query(sql)
            .bind(code)
            .bind(name.as_str())
            .bind(doses)
            .bind(formula.strength.as_str())
            .bind(formula.size.ml())
            .bind(now())
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

impl TryFrom<&SqliteRow> for SavedFormula {
    type Error = StoreError;

    fn try_from(row: &SqliteRow) -> Result<Self, Self::Error> {
        let code: String = row.try_get("code")?;
        let corrupt = |what: &str| StoreError::Corrupt(format!("{what} de la fórmula {code}"));
        let doses: Vec<StoredDose> =
            serde_json::from_str(row.try_get("doses")?).map_err(|_| corrupt("las materias"))?;
        let strength = row.try_get::<&str, _>("strength")?.parse().map_err(|_| corrupt("la intensidad"))?;
        let size = Size::try_from(row.try_get::<u32, _>("size_ml")?).map_err(|_| corrupt("el tamaño"))?;
        let formula = Formula::new(doses.iter().map(|dose| (dose.material.as_str(), dose.parts)), strength, size)
            .map_err(|_| corrupt("la receta"))?;
        let name = row.try_get::<&str, _>("name")?.parse().map_err(|_| corrupt("el nombre"))?;
        Ok(Self { code, name, formula })
    }
}
