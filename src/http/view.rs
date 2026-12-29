//! Datos ya preparados para plantillas y para la API.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use time::{OffsetDateTime, macros::format_description};

use super::{AppState, error::AppError};
use crate::{
    domain::{CATALOG, Formula, Material, Plan, Rgb, Size, Stage, Strength},
    store::SavedFormula,
};

/// Lo que necesita `base.html` en cualquier página.
pub struct Shell {
    pub css: String,
    pub js: String,
    pub title: String,
    pub description: String,
    pub url: String,
    pub card: String,
    /// Nombre de la escena que monta el navegador.
    pub scene: &'static str,
    /// Las páginas personales no deben aparecer en buscadores.
    pub indexed: bool,
}

impl Shell {
    pub fn new(state: &AppState, scene: &'static str, path: &str, title: &str, description: &str) -> Self {
        let base = &state.config.base_url;
        Self {
            css: state.assets.url("app.css"),
            js: state.assets.url("app.js"),
            title: title.to_owned(),
            description: description.to_owned(),
            url: format!("{base}{path}"),
            card: format!("{base}/p/patio-mojado/tarjeta.png"),
            scene,
            indexed: true,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FormulaInput {
    doses: Vec<DoseInput>,
    strength: Strength,
    size_ml: Size,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DoseInput {
    material: String,
    parts: u8,
}

impl TryFrom<FormulaInput> for Formula {
    type Error = AppError;

    fn try_from(input: FormulaInput) -> Result<Self, Self::Error> {
        let doses = input.doses.iter().map(|dose| (dose.material.as_str(), dose.parts));
        Ok(Self::new(doses, input.strength, input.size_ml)?)
    }
}

#[derive(Debug, Serialize)]
pub struct Quote {
    pub color: Rgb,
    pub price_cents: u32,
    pub refill_cents: u32,
    pub hold_hours: u32,
    pub oil_percent: u32,
    pub story: String,
    pub shares: Vec<Share>,
}

#[derive(Debug, Serialize)]
pub struct Share {
    pub slug: &'static str,
    pub name: &'static str,
    pub stage: &'static str,
    pub window: &'static str,
    pub color: Rgb,
    pub percent: u32,
    pub parts: u8,
}

impl From<&Formula> for Quote {
    fn from(formula: &Formula) -> Self {
        let price_cents = formula.price_cents();
        Self {
            color: formula.color(),
            price_cents,
            refill_cents: Plan::Recarga.total_cents(price_cents),
            hold_hours: formula.hold_hours(),
            oil_percent: formula.strength.oil_percent(),
            story: formula.story(),
            shares: formula
                .shares()
                .into_iter()
                .zip(formula.doses())
                .map(|((material, percent), dose)| Share {
                    slug: material.slug,
                    name: material.name,
                    stage: material.stage.label(),
                    window: material.stage.window(),
                    color: material.color,
                    percent,
                    parts: dose.parts,
                })
                .collect(),
        }
    }
}

/// Un perfume guardado con todo lo que se muestra de él.
#[derive(Debug, Serialize)]
pub struct Perfume {
    pub code: String,
    pub name: String,
    pub strength: Strength,
    pub strength_label: &'static str,
    pub size_ml: Size,
    #[serde(flatten)]
    pub quote: Quote,
}

impl Perfume {
    pub fn ml(&self) -> u32 {
        self.size_ml.ml()
    }

    pub fn ingredients(&self) -> String {
        self.quote.shares.iter().map(|share| share.name).collect::<Vec<_>>().join(", ")
    }
}

impl From<SavedFormula> for Perfume {
    fn from(saved: SavedFormula) -> Self {
        Self {
            quote: Quote::from(&saved.formula),
            strength: saved.formula.strength,
            strength_label: saved.formula.strength.label(),
            size_ml: saved.formula.size,
            name: saved.name.to_string(),
            code: saved.code,
        }
    }
}

pub struct Choice {
    pub material: &'static Material,
    pub sold_out: bool,
}

pub struct StageGroup {
    pub stage: Stage,
    pub choices: Vec<Choice>,
}

/// El catálogo por momentos, con lo que está agotado señalado.
pub fn materials_by_stage(sold_out: &HashSet<String>) -> Vec<StageGroup> {
    let choice = |material: &'static Material| Choice { material, sold_out: sold_out.contains(material.slug) };
    [Stage::Salida, Stage::Corazon, Stage::Fondo]
        .into_iter()
        .map(|stage| StageGroup {
            stage,
            choices: CATALOG.iter().filter(|material| material.stage == stage).map(choice).collect(),
        })
        .collect()
}

/// JSON apto para una etiqueta `<script>`: ningún `<` puede cerrarla.
pub fn embed_json(value: &impl Serialize) -> Result<String, AppError> {
    let json = serde_json::to_string(value).map_err(|error| AppError::Internal(error.into()))?;
    Ok(json.replace('<', "\\u003c"))
}

pub fn format_date(timestamp: i64) -> String {
    let format = format_description!("[day]/[month]/[year] [hour]:[minute] UTC");
    OffsetDateTime::from_unix_timestamp(timestamp).ok().and_then(|date| date.format(&format).ok()).unwrap_or_default()
}

/// Filtros disponibles en las plantillas.
pub mod filters {
    #[allow(clippy::unnecessary_wraps, clippy::trivially_copy_pass_by_ref)] // firma que exige Askama
    pub fn dollars(cents: &u32, _: &dyn askama::Values) -> askama::Result<String> {
        Ok(format!("${}", cents / 100))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_are_readable() {
        assert_eq!(format_date(0), "01/01/1970 00:00 UTC");
    }

    #[test]
    fn embedded_json_cannot_close_its_script_tag() {
        let json = embed_json(&"</script><b>").expect("serializable");
        assert!(!json.contains('<'));
        assert_eq!(serde_json::from_str::<String>(&json).expect("JSON válido"), "</script><b>");
    }
}
