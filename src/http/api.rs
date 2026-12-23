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
    view::{FormulaInput, Perfume, Quote},
};
use crate::domain::{
    BottleName, Formula, Plan,
    order::{Delivery, RawDelivery},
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
    let saved = state.store.save_formula(name, input.formula.try_into()?).await?;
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
    let order = state.store.place_order(&formula, input.plan, &delivery, &input.idempotency_key).await?;
    tracing::info!(number = order.number, "pedido recibido");
    Ok((
        StatusCode::CREATED,
        Json(Receipt {
            number: order.number,
            perfume: order.formula_name,
            plan: order.plan.label(),
            total_cents: order.total_cents,
            status: order.status.label(),
        }),
    ))
}
