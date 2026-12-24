use axum::{
    Json,
    extract::{FromRequest, Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};

use super::{
    AppState,
    error::AppError,
    security::is_same_site,
    view::{FormulaInput, Perfume, Quote, format_date},
};
use crate::{
    domain::{
        BottleName, Formula, Order, Plan,
        order::{Delivery, RawDelivery},
    },
    store::StoreError,
};

/// `Json` con nuestros mensajes de error en lugar de los de Axum.
#[derive(FromRequest)]
#[from_request(via(axum::Json), rejection(AppError))]
pub struct Body<T>(T);

pub async fn quote(Body(input): Body<FormulaInput>) -> Result<Json<Quote>, AppError> {
    Ok(Json(Quote::from(&Formula::try_from(input)?)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewFormula {
    name: String,
    formula: FormulaInput,
}

pub async fn save_formula(
    State(state): State<AppState>,
    headers: HeaderMap,
    Body(input): Body<NewFormula>,
) -> Result<(StatusCode, Json<Perfume>), AppError> {
    if !is_same_site(&headers, &state.config.base_url) {
        return Err(AppError::CrossSite);
    }
    let name: BottleName = input.name.parse()?;
    let formula = Formula::try_from(input.formula)?;
    formula.ensure_available(&state.store.sold_out().await?)?;
    let saved = state.store.save_formula(name, formula).await?;
    Ok((StatusCode::CREATED, Json(saved.into())))
}

pub async fn formula(State(state): State<AppState>, Path(code): Path<String>) -> Result<Json<Perfume>, AppError> {
    Ok(Json(state.store.formula(&code).await?.into()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewOrder {
    formula_code: String,
    plan: Plan,
    delivery: RawDelivery,
    idempotency_key: String,
}

#[derive(Serialize)]
pub struct Receipt {
    number: String,
    perfume: String,
    plan: &'static str,
    total_cents: u32,
    status: &'static str,
}

impl From<Order> for Receipt {
    fn from(order: Order) -> Self {
        Self {
            number: order.number,
            perfume: order.formula_name,
            plan: order.plan.label(),
            total_cents: order.total_cents,
            status: order.status.label(),
        }
    }
}

pub async fn place_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Body(input): Body<NewOrder>,
) -> Result<(StatusCode, Json<Receipt>), AppError> {
    if !is_same_site(&headers, &state.config.base_url) {
        return Err(AppError::CrossSite);
    }
    if !(16..=64).contains(&input.idempotency_key.len()) || !input.idempotency_key.is_ascii() {
        return Err(AppError::Invalid("Recarga la página y vuelve a enviar el pedido.".into()));
    }
    let delivery = Delivery::parse(&input.delivery)?;
    let formula = state.store.formula(&input.formula_code).await?;
    formula.formula.ensure_available(&state.store.sold_out().await?)?;
    let order = state.store.place_order(&formula, input.plan, &delivery, &input.idempotency_key).await?;
    tracing::info!(number = order.number, "pedido recibido");
    Ok((StatusCode::CREATED, Json(order.into())))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Search {
    number: String,
    email: String,
}

/// Lo que ve quien consulta su pedido. Ni la dirección ni la nota del taller.
#[derive(Serialize)]
pub struct Tracking {
    #[serde(flatten)]
    receipt: Receipt,
    placed: String,
    explanation: &'static str,
    bottle: Perfume,
}

pub async fn find_order(State(state): State<AppState>, Body(input): Body<Search>) -> Result<Json<Tracking>, AppError> {
    let (number, email) = (input.number.trim().to_uppercase(), input.email.trim().to_lowercase());
    // La misma respuesta si falla el número o el correo: no revela qué pedidos existen.
    let order = match state.store.order(&number).await {
        Ok(order) if order.delivery.email == email => order,
        Ok(_) | Err(StoreError::NotFound) => {
            return Err(AppError::Invalid("No encontramos un pedido con ese número y ese correo.".into()));
        }
        Err(error) => return Err(error.into()),
    };
    let bottle = state.store.formula(&order.formula_code).await?.into();
    Ok(Json(Tracking {
        placed: format_date(order.created_at),
        explanation: order.status.explanation(),
        bottle,
        receipt: order.into(),
    }))
}
