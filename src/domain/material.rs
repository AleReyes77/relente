//! Las doce materias de la casa.

use serde::Serialize;

use super::Rgb;

/// Momento en que una materia se percibe sobre la piel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Salida,
    Corazon,
    Fondo,
}

impl Stage {
    pub fn label(self) -> &'static str {
        match self {
            Self::Salida => "Salida",
            Self::Corazon => "Corazón",
            Self::Fondo => "Fondo",
        }
    }

    pub fn window(self) -> &'static str {
        match self {
            Self::Salida => "primeros 20 minutos",
            Self::Corazon => "hasta la cuarta hora",
            Self::Fondo => "lo que queda en la ropa",
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Material {
    pub slug: &'static str,
    pub name: &'static str,
    pub stage: Stage,
    /// Fragmento que completa frases como «Empieza con …».
    pub scene: &'static str,
    pub description: &'static str,
    pub color: Rgb,
    /// Recargo por cada 10 ml de perfume cuando la materia va sola.
    #[serde(skip)]
    pub surcharge_cents: u32,
    /// Horas que aguanta sobre la piel.
    #[serde(skip)]
    pub hold_hours: u8,
}

impl Material {
    pub fn find(slug: &str) -> Option<&'static Self> {
        CATALOG.iter().find(|material| material.slug == slug)
    }
}

pub static CATALOG: [Material; 12] = [
    Material {
        slug: "lluvia",
        name: "Lluvia",
        stage: Stage::Salida,
        scene: "la primera lluvia sobre asfalto caliente",
        description: "El olor que sube del suelo cuando empieza a llover: tierra, piedra y ozono.",
        color: Rgb(62, 124, 158),
        surcharge_cents: 90,
        hold_hours: 3,
    },
    Material {
        slug: "sal",
        name: "Sal",
        stage: Stage::Salida,
        scene: "sal seca sobre la piel",
        description: "Lo que queda en los hombros al salir del mar, cuando el sol ya secó el agua.",
        color: Rgb(120, 196, 190),
        surcharge_cents: 60,
        hold_hours: 3,
    },
    Material {
        slug: "mandarina",
        name: "Mandarina",
        stage: Stage::Salida,
        scene: "una mandarina pelada con las uñas",
        description: "Más cáscara que jugo: aceite amargo en los dedos y un segundo de azúcar.",
        color: Rgb(240, 116, 24),
        surcharge_cents: 50,
        hold_hours: 2,
    },
    Material {
        slug: "higo",
        name: "Higo",
        stage: Stage::Corazon,
        scene: "un higo recién abierto",
        description: "Hoja verde, leche blanca y pulpa madura. Dulce, pero con sombra.",
        color: Rgb(148, 38, 92),
        surcharge_cents: 120,
        hold_hours: 5,
    },
    Material {
        slug: "azahar",
        name: "Azahar",
        stage: Stage::Corazon,
        scene: "azahar cortado de madrugada",
        description: "La flor del naranjo antes del calor: limpia, un poco verde, casi jabón.",
        color: Rgb(236, 206, 128),
        surcharge_cents: 260,
        hold_hours: 5,
    },
    Material {
        slug: "rosa",
        name: "Rosa",
        stage: Stage::Corazon,
        scene: "una rosa que ya se está abriendo de más",
        description: "Nada de ramo de regalo. Pétalo oscuro, pimienta y algo de vino.",
        color: Rgb(206, 22, 54),
        surcharge_cents: 320,
        hold_hours: 6,
    },
    Material {
        slug: "cafe",
        name: "Café en cereza",
        stage: Stage::Corazon,
        scene: "café todavía en la rama",
        description: "El fruto antes del tueste: rojo, ácido, con olor a hoja mojada.",
        color: Rgb(170, 30, 36),
        surcharge_cents: 110,
        hold_hours: 5,
    },
    Material {
        slug: "cacao",
        name: "Cacao",
        stage: Stage::Fondo,
        scene: "cacao molido a mano",
        description: "Polvo amargo en el aire de una cocina grande. Casi no es dulce.",
        color: Rgb(128, 66, 32),
        surcharge_cents: 130,
        hold_hours: 8,
    },
    Material {
        slug: "cedro",
        name: "Cedro",
        stage: Stage::Fondo,
        scene: "cedro recién cortado",
        description: "Viruta, lápiz afilado y el cajón donde se guardan las cartas.",
        color: Rgb(196, 112, 52),
        surcharge_cents: 100,
        hold_hours: 9,
    },
    Material {
        slug: "cuero",
        name: "Cuero",
        stage: Stage::Fondo,
        scene: "el cuero de una chaqueta prestada",
        description: "Tibio, algo ahumado. Huele a alguien más antes de oler a ti.",
        color: Rgb(150, 62, 26),
        surcharge_cents: 150,
        hold_hours: 11,
    },
    Material {
        slug: "humo",
        name: "Humo",
        stage: Stage::Fondo,
        scene: "humo que se quedó en la ropa",
        description: "Resina quemada despacio, en un cuarto con la ventana entreabierta.",
        color: Rgb(92, 112, 172),
        surcharge_cents: 170,
        hold_hours: 12,
    },
    Material {
        slug: "ceniza",
        name: "Ceniza volcánica",
        stage: Stage::Fondo,
        scene: "ceniza de volcán todavía tibia",
        description: "Mineral y seca, con un filo de azufre. Sostiene todo lo que tenga encima.",
        color: Rgb(86, 92, 118),
        surcharge_cents: 140,
        hold_hours: 12,
    },
];

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn slugs_are_unique() {
        let slugs: HashSet<_> = CATALOG.iter().map(|material| material.slug).collect();
        assert_eq!(slugs.len(), CATALOG.len());
    }

    #[test]
    fn every_stage_offers_a_choice() {
        for stage in [Stage::Salida, Stage::Corazon, Stage::Fondo] {
            assert!(CATALOG.iter().filter(|material| material.stage == stage).count() >= 3);
        }
    }
}
