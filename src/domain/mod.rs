//! Reglas del negocio. Nada aquí conoce HTTP ni la base de datos.

pub mod color;
pub mod formula;
pub mod material;
pub mod order;

pub use color::Rgb;
pub use formula::{BottleName, Dose, Formula, FormulaError, Size, Strength};
pub use material::{CATALOG, Material, Stage};
pub use order::{Order, OrderError, OrderStatus, Plan};
