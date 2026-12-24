//! Pedidos y sus datos de entrega.

use std::str::FromStr;

use serde::{Deserialize, Serialize};

use super::formula::UnknownVariant;

const REFILL_PERCENT: u32 = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Plan {
    UnaVez,
    Recarga,
}

impl Plan {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UnaVez => "una_vez",
            Self::Recarga => "recarga",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::UnaVez => "Una vez",
            Self::Recarga => "Recarga cada dos meses",
        }
    }

    /// Precio de cada envío, redondeado al dólar.
    pub fn total_cents(self, bottle_cents: u32) -> u32 {
        match self {
            Self::UnaVez => bottle_cents,
            Self::Recarga => (bottle_cents * REFILL_PERCENT / 100 + 50) / 100 * 100,
        }
    }
}

impl FromStr for Plan {
    type Err = UnknownVariant;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        [Self::UnaVez, Self::Recarga].into_iter().find(|plan| plan.as_str() == value).ok_or(UnknownVariant)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderStatus {
    Pendiente,
    Macerando,
    Enviado,
    Cancelado,
}

impl OrderStatus {
    pub const ALL: [Self; 4] = [Self::Pendiente, Self::Macerando, Self::Enviado, Self::Cancelado];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pendiente => "pendiente",
            Self::Macerando => "macerando",
            Self::Enviado => "enviado",
            Self::Cancelado => "cancelado",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Pendiente => "Pendiente de pago",
            Self::Macerando => "Macerando",
            Self::Enviado => "Enviado",
            Self::Cancelado => "Cancelado",
        }
    }

    /// Lo que lee quien consulta su pedido.
    pub fn explanation(self) -> &'static str {
        match self {
            Self::Pendiente => "Lo recibimos. Empezamos a prepararlo en cuanto se confirme el pago.",
            Self::Macerando => "Ya está mezclado. Reposa 21 días a oscuras antes de salir.",
            Self::Enviado => "Va en camino a la dirección que nos diste.",
            Self::Cancelado => "Este pedido se canceló. No se preparará ni se cobrará.",
        }
    }
}

impl FromStr for OrderStatus {
    type Err = UnknownVariant;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Self::ALL.into_iter().find(|status| status.as_str() == value).ok_or(UnknownVariant)
    }
}

/// Un campo del formulario que no pasó la revisión.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FieldError {
    pub field: &'static str,
    pub message: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("Revisa los datos de entrega.")]
pub struct OrderError(pub Vec<FieldError>);

/// Datos de entrega ya validados: solo se construyen con [`Delivery::parse`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Delivery {
    pub customer: String,
    pub email: String,
    pub address: String,
    pub city: String,
    pub country: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RawDelivery {
    pub customer: String,
    pub email: String,
    pub address: String,
    pub city: String,
    pub country: String,
}

/// De vuelta a texto, para llenar el formulario con el que se corrige.
impl From<Delivery> for RawDelivery {
    fn from(Delivery { customer, email, address, city, country }: Delivery) -> Self {
        Self { customer, email, address, city, country }
    }
}

impl Delivery {
    /// Revisa todos los campos y devuelve todos los errores juntos.
    pub fn parse(raw: &RawDelivery) -> Result<Self, OrderError> {
        let mut errors = Vec::new();
        let mut text = |field, value: &str, max: usize, message| {
            let clean = value.split_whitespace().collect::<Vec<_>>().join(" ");
            if clean.chars().count() < 2 || clean.chars().count() > max || clean.chars().any(char::is_control) {
                errors.push(FieldError { field, message });
            }
            clean
        };
        let customer = text("customer", &raw.customer, 80, "Escribe tu nombre completo.");
        let address = text("address", &raw.address, 160, "Escribe la calle y el número o una referencia.");
        let city = text("city", &raw.city, 80, "Escribe tu ciudad.");
        let country = text("country", &raw.country, 60, "Escribe tu país.");
        let email = raw.email.trim().to_lowercase();
        if !looks_like_email(&email) {
            errors.push(FieldError { field: "email", message: "Escribe un correo completo, como nombre@correo.com." });
        }
        if errors.is_empty() { Ok(Self { customer, email, address, city, country }) } else { Err(OrderError(errors)) }
    }
}

/// Filtro contra errores de tecleo. Que el correo exista solo lo prueba un envío.
fn looks_like_email(email: &str) -> bool {
    let Some((user, domain)) = email.rsplit_once('@') else { return false };
    let labels: Vec<_> = domain.split('.').collect();
    email.len() <= 254
        && !user.is_empty()
        && !email.chars().any(|c| c.is_whitespace() || c.is_control())
        && !user.contains('@')
        && labels.len() >= 2
        && labels.iter().all(|label| !label.is_empty() && label.chars().all(|c| c.is_alphanumeric() || c == '-'))
}

#[derive(Debug, Clone)]
pub struct Order {
    pub number: String,
    pub formula_code: String,
    pub formula_name: String,
    pub plan: Plan,
    pub total_cents: u32,
    pub delivery: Delivery,
    pub status: OrderStatus,
    /// Nota del taller; nunca sale del panel.
    pub note: String,
    pub created_at: i64,
}

impl Order {
    /// Si todas las palabras buscadas aparecen en el pedido, sin importar tildes.
    pub fn matches(&self, search: &str) -> bool {
        let Delivery { customer, email, city, .. } = &self.delivery;
        let text = fold(&[&self.number, &self.formula_name, customer, email, city].map(String::as_str).join(" "));
        fold(search).split_whitespace().all(|word| text.contains(word))
    }
}

/// Minúsculas y sin tildes: «lucia» encuentra a «Lucía».
fn fold(text: &str) -> String {
    let plain = |c| match c {
        'á' | 'à' | 'ä' | 'â' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        other => other,
    };
    text.to_lowercase().chars().map(plain).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw() -> RawDelivery {
        RawDelivery {
            customer: "  Ana   Prueba ".into(),
            email: " Ana@Ejemplo.COM ".into(),
            address: "Calle de prueba 12".into(),
            city: "León".into(),
            country: "Nicaragua".into(),
        }
    }

    #[test]
    fn cleans_valid_details() {
        let delivery = Delivery::parse(&raw()).expect("datos válidos");
        assert_eq!(delivery.customer, "Ana Prueba");
        assert_eq!(delivery.email, "ana@ejemplo.com");
    }

    #[test]
    fn reports_every_problem_at_once() {
        let OrderError(errors) =
            Delivery::parse(&RawDelivery { email: "ana@".into(), city: " ".into(), ..raw() }).expect_err("inválidos");
        let fields: Vec<_> = errors.iter().map(|error| error.field).collect();
        assert_eq!(fields, ["city", "email"]);
    }

    #[test]
    fn rejects_malformed_emails() {
        for bad in ["", "ana", "ana@", "@ejemplo.com", "ana@ejemplo", "a b@ejemplo.com", "a@b@c.com", "ana@.com"] {
            assert!(!looks_like_email(bad), "{bad:?} no debería pasar");
        }
    }

    #[test]
    fn orders_are_found_without_accents_or_order() {
        let order = Order {
            number: "RL-7KQ2MD".into(),
            formula_code: "finca".into(),
            formula_name: "Ñandú".into(),
            plan: Plan::UnaVez,
            total_cents: 8_600,
            delivery: Delivery::parse(&raw()).expect("datos válidos"),
            status: OrderStatus::Pendiente,
            note: String::new(),
            created_at: 0,
        };
        for search in ["", "ana leon", "LEÓN prueba", "rl-7kq2", "nandu", "ejemplo.com"] {
            assert!(order.matches(search), "{search:?} debería encontrarlo");
        }
        assert!(!order.matches("ana granada"));
    }

    #[test]
    fn a_refill_costs_twenty_percent_less() {
        assert_eq!(Plan::UnaVez.total_cents(8_600), 8_600);
        assert_eq!(Plan::Recarga.total_cents(8_600), 6_900);
    }
}
