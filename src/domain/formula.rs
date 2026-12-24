//! Una fórmula: de una a tres materias, una intensidad y un frasco.

use std::{collections::HashSet, fmt, str::FromStr};

use serde::{Deserialize, Serialize};

use super::{CATALOG, Material, Rgb, color};

pub const MAX_MATERIALS: usize = 3;
pub const MAX_PARTS: u8 = 5;
pub const MAX_NAME_CHARS: usize = 22;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum FormulaError {
    #[error("Elige al menos una materia.")]
    Empty,
    #[error("Un perfume lleva como máximo {MAX_MATERIALS} materias.")]
    TooManyMaterials,
    #[error("La materia «{0}» no existe.")]
    UnknownMaterial(String),
    #[error("«{0}» está repetida.")]
    Repeated(&'static str),
    #[error("La proporción de cada materia va de 1 a {MAX_PARTS}.")]
    PartsOutOfRange,
    #[error("«{0}» se agotó por ahora. Elige otra materia.")]
    SoldOut(&'static str),
    #[error("Escribe un nombre para grabarlo en el frasco.")]
    NameEmpty,
    #[error("El nombre admite hasta {MAX_NAME_CHARS} caracteres.")]
    NameTooLong,
    #[error("El nombre solo admite letras, números, espacios y signos sencillos.")]
    NameInvalid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Dose {
    pub material: &'static Material,
    pub parts: u8,
}

impl PartialEq for Material {
    fn eq(&self, other: &Self) -> bool {
        self.slug == other.slug
    }
}

impl Eq for Material {}

/// Concentración de aceites en alcohol.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Strength {
    Bruma,
    Rocio,
    Aguacero,
}

impl Strength {
    pub const ALL: [Self; 3] = [Self::Bruma, Self::Rocio, Self::Aguacero];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Bruma => "bruma",
            Self::Rocio => "rocio",
            Self::Aguacero => "aguacero",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Bruma => "Bruma",
            Self::Rocio => "Rocío",
            Self::Aguacero => "Aguacero",
        }
    }

    pub fn oil_percent(self) -> u32 {
        match self {
            Self::Bruma => 8,
            Self::Rocio => 15,
            Self::Aguacero => 22,
        }
    }

    fn price_percent(self) -> u32 {
        match self {
            Self::Bruma => 100,
            Self::Rocio => 118,
            Self::Aguacero => 140,
        }
    }

    fn hold_percent(self) -> u32 {
        match self {
            Self::Bruma => 60,
            Self::Rocio => 85,
            Self::Aguacero => 115,
        }
    }
}

impl FromStr for Strength {
    type Err = UnknownVariant;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Self::ALL.into_iter().find(|strength| strength.as_str() == value).ok_or(UnknownVariant)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("valor desconocido")]
pub struct UnknownVariant;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u32", into = "u32")]
pub enum Size {
    Ml30,
    Ml50,
    Ml100,
}

impl Size {
    pub const ALL: [Self; 3] = [Self::Ml30, Self::Ml50, Self::Ml100];

    pub fn ml(self) -> u32 {
        match self {
            Self::Ml30 => 30,
            Self::Ml50 => 50,
            Self::Ml100 => 100,
        }
    }

    fn base_cents(self) -> u32 {
        match self {
            Self::Ml30 => 4_800,
            Self::Ml50 => 6_800,
            Self::Ml100 => 10_400,
        }
    }
}

impl From<Size> for u32 {
    fn from(size: Size) -> Self {
        size.ml()
    }
}

impl TryFrom<u32> for Size {
    type Error = UnknownVariant;

    fn try_from(ml: u32) -> Result<Self, Self::Error> {
        Self::ALL.into_iter().find(|size| size.ml() == ml).ok_or(UnknownVariant)
    }
}

/// Nombre grabado en el frasco, ya validado.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BottleName(String);

impl BottleName {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for BottleName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl FromStr for BottleName {
    type Err = FormulaError;

    fn from_str(raw: &str) -> Result<Self, Self::Err> {
        let name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() {
            return Err(FormulaError::NameEmpty);
        }
        if name.chars().count() > MAX_NAME_CHARS {
            return Err(FormulaError::NameTooLong);
        }
        if !name.chars().all(|c| c.is_alphanumeric() || " .,'’-&!?¡¿".contains(c)) {
            return Err(FormulaError::NameInvalid);
        }
        Ok(Self(name))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Formula {
    doses: Vec<Dose>,
    pub strength: Strength,
    pub size: Size,
}

impl Formula {
    /// Construye una fórmula válida; las materias quedan ordenadas por momento.
    pub fn new<'a>(
        doses: impl IntoIterator<Item = (&'a str, u8)>,
        strength: Strength,
        size: Size,
    ) -> Result<Self, FormulaError> {
        let mut parsed: Vec<Dose> = Vec::with_capacity(MAX_MATERIALS);
        for (slug, parts) in doses {
            if parsed.len() == MAX_MATERIALS {
                return Err(FormulaError::TooManyMaterials);
            }
            let material =
                Material::find(slug).ok_or_else(|| FormulaError::UnknownMaterial(slug.chars().take(24).collect()))?;
            if parsed.iter().any(|dose| dose.material == material) {
                return Err(FormulaError::Repeated(material.name));
            }
            if !(1..=MAX_PARTS).contains(&parts) {
                return Err(FormulaError::PartsOutOfRange);
            }
            parsed.push(Dose { material, parts });
        }
        if parsed.is_empty() {
            return Err(FormulaError::Empty);
        }
        parsed.sort_by_key(|dose| dose.material.stage);
        Ok(Self { doses: parsed, strength, size })
    }

    pub fn doses(&self) -> &[Dose] {
        &self.doses
    }

    fn total_parts(&self) -> u32 {
        self.doses.iter().map(|dose| u32::from(dose.parts)).sum()
    }

    /// Rechaza la mezcla si lleva una materia agotada.
    pub fn ensure_available(&self, sold_out: &HashSet<String>) -> Result<(), FormulaError> {
        match self.doses.iter().find(|dose| sold_out.contains(dose.material.slug)) {
            Some(dose) => Err(FormulaError::SoldOut(dose.material.name)),
            None => Ok(()),
        }
    }

    /// Porcentaje de cada materia. Siempre suma 100.
    pub fn shares(&self) -> Vec<(&'static Material, u32)> {
        self.split(100)
    }

    /// Aceites del frasco, en centésimas de mililitro: 50 ml al 15 % son 7,50 ml.
    pub fn oil_volume(&self) -> u32 {
        self.size.ml() * self.strength.oil_percent()
    }

    /// Cuánto se vierte de cada materia, en centésimas de mililitro.
    pub fn pours(&self) -> Vec<(&'static Material, u32)> {
        self.split(self.oil_volume())
    }

    /// Reparte una cantidad entera según las partes, sin perder ni una unidad
    /// (método del resto mayor).
    fn split(&self, amount: u32) -> Vec<(&'static Material, u32)> {
        let total = self.total_parts();
        let mut shares: Vec<_> = self
            .doses
            .iter()
            .map(|dose| {
                let scaled = u32::from(dose.parts) * amount;
                (dose.material, scaled / total, scaled % total)
            })
            .collect();
        let missing = amount - shares.iter().map(|(_, share, _)| share).sum::<u32>();
        let mut by_remainder: Vec<usize> = (0..shares.len()).collect();
        by_remainder.sort_by_key(|&index| std::cmp::Reverse(shares[index].2));
        for index in by_remainder.into_iter().take(missing as usize) {
            shares[index].1 += 1;
        }
        shares.into_iter().map(|(material, share, _)| (material, share)).collect()
    }

    pub fn color(&self) -> Rgb {
        color::blend(self.doses.iter().map(|dose| (dose.material.color, dose.parts)))
    }

    /// Precio de un frasco en centavos, redondeado al dólar.
    pub fn price_cents(&self) -> u32 {
        let base = self.size.base_cents() * self.strength.price_percent() / 100;
        let weighted: u32 =
            self.doses.iter().map(|dose| dose.material.surcharge_cents * u32::from(dose.parts)).sum::<u32>();
        let surcharge = weighted * self.size.ml() / (self.total_parts() * 10);
        (base + surcharge + 50) / 100 * 100
    }

    /// El perfume más económico que se puede pedir: el «desde» de la portada.
    pub fn starting_price_cents() -> u32 {
        CATALOG
            .iter()
            .map(|material| {
                let doses = vec![Dose { material, parts: 1 }];
                Self { doses, strength: Strength::Bruma, size: Size::Ml30 }.price_cents()
            })
            .min()
            .unwrap_or_else(|| Size::Ml30.base_cents())
    }

    pub fn hold_hours(&self) -> u32 {
        let weighted: u32 =
            self.doses.iter().map(|dose| u32::from(dose.material.hold_hours) * u32::from(dose.parts)).sum();
        (weighted * self.strength.hold_percent() / (self.total_parts() * 100)).max(1)
    }

    /// Una frase que cuenta el perfume en el orden en que se percibe.
    pub fn story(&self) -> String {
        match self.doses.as_slice() {
            [only] => format!("De principio a fin, {}.", only.material.scene),
            [first, last] => format!("Empieza con {} y se queda en {}.", first.material.scene, last.material.scene),
            [first, middle, last] => format!(
                "Empieza con {}, sigue con {} y se queda en {}.",
                first.material.scene, middle.material.scene, last.material.scene
            ),
            _ => String::new(), // `new` garantiza entre 1 y 3 materias
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn formula(doses: &[(&str, u8)]) -> Result<Formula, FormulaError> {
        Formula::new(doses.iter().copied(), Strength::Rocio, Size::Ml50)
    }

    #[test]
    fn rejects_what_cannot_be_bottled() {
        assert_eq!(formula(&[]), Err(FormulaError::Empty));
        assert_eq!(formula(&[("oro", 1)]), Err(FormulaError::UnknownMaterial("oro".into())));
        assert_eq!(formula(&[("rosa", 1), ("rosa", 2)]), Err(FormulaError::Repeated("Rosa")));
        assert_eq!(formula(&[("rosa", 0)]), Err(FormulaError::PartsOutOfRange));
        assert_eq!(formula(&[("rosa", 6)]), Err(FormulaError::PartsOutOfRange));
        assert_eq!(formula(&[("rosa", 1), ("higo", 1), ("cedro", 1), ("sal", 1)]), Err(FormulaError::TooManyMaterials));
    }

    #[test]
    fn materials_are_ordered_as_they_are_perceived() {
        let slugs: Vec<_> = formula(&[("cedro", 2), ("higo", 1), ("lluvia", 3)])
            .expect("fórmula válida")
            .doses()
            .iter()
            .map(|dose| dose.material.slug)
            .collect();
        assert_eq!(slugs, ["lluvia", "higo", "cedro"]);
    }

    #[test]
    fn shares_always_add_up_to_one_hundred() {
        for a in 1..=MAX_PARTS {
            for b in 1..=MAX_PARTS {
                for c in 1..=MAX_PARTS {
                    let shares = formula(&[("sal", a), ("rosa", b), ("humo", c)]).expect("válida").shares();
                    assert_eq!(shares.iter().map(|(_, share)| share).sum::<u32>(), 100, "{a}/{b}/{c}");
                }
            }
        }
    }

    #[test]
    fn the_recipe_fills_the_bottle_exactly() {
        // 50 ml al 15 % son 7,50 ml de aceites: 2/7 de lluvia, 3/7 de higo y 2/7 de cedro.
        let mix = formula(&[("lluvia", 2), ("higo", 3), ("cedro", 2)]).expect("válida");
        let pours: Vec<_> = mix.pours().iter().map(|(material, amount)| (material.slug, *amount)).collect();
        assert_eq!(pours, [("lluvia", 214), ("higo", 322), ("cedro", 214)]);
        assert_eq!(mix.oil_volume(), 750);
    }

    #[test]
    fn a_sold_out_material_blocks_the_mix() {
        let mix = formula(&[("rosa", 1), ("cedro", 1)]).expect("válida");
        assert_eq!(mix.ensure_available(&HashSet::new()), Ok(()));
        assert_eq!(mix.ensure_available(&HashSet::from(["cedro".to_owned()])), Err(FormulaError::SoldOut("Cedro")));
    }

    #[test]
    fn price_grows_with_size_and_strength() {
        let price = |strength, size| Formula::new([("higo", 2)], strength, size).expect("válida").price_cents();
        assert!(price(Strength::Bruma, Size::Ml30) < price(Strength::Bruma, Size::Ml50));
        assert!(price(Strength::Bruma, Size::Ml50) < price(Strength::Rocio, Size::Ml50));
        assert!(price(Strength::Rocio, Size::Ml50) < price(Strength::Aguacero, Size::Ml50));
    }

    #[test]
    fn price_is_exact_and_in_whole_dollars() {
        // 6800 * 118 % = 8024; recargo 120 * 50 / 10 = 600; 8624 → 8600.
        let price = Formula::new([("higo", 4)], Strength::Rocio, Size::Ml50).expect("válida").price_cents();
        assert_eq!(price, 8_600);
    }

    #[test]
    fn proportions_alone_do_not_change_a_single_material_price() {
        let price = |parts| formula(&[("rosa", parts)]).expect("válida").price_cents();
        assert_eq!(price(1), price(5));
    }

    #[test]
    fn names_are_trimmed_and_checked() {
        assert_eq!("  Patio   mojado ".parse::<BottleName>().expect("válido").as_str(), "Patio mojado");
        assert_eq!("   ".parse::<BottleName>(), Err(FormulaError::NameEmpty));
        assert_eq!("<script>".parse::<BottleName>(), Err(FormulaError::NameInvalid));
        assert_eq!("a".repeat(23).parse::<BottleName>(), Err(FormulaError::NameTooLong));
        assert!("Ñandú 4 a.m.".parse::<BottleName>().is_ok());
    }
}
