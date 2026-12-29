//! Lista de pedidos y ficha de cada uno.

use askama::Template;
use axum::{
    Form,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Redirect, Response},
};
use serde::Deserialize;

use super::back;
use crate::{
    domain::{
        Order, OrderError, OrderStatus,
        order::{Delivery, FieldError, RawDelivery},
    },
    http::{
        AppState,
        error::{AppError, PageError},
        view::{Perfume, filters, format_date},
    },
};

const SHOWN: u32 = 200;
const MAX_NOTE: usize = 500;

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    q: String,
    #[serde(default)]
    estado: String,
}

struct Row {
    order: Order,
    placed: String,
}

#[derive(Template)]
#[template(path = "admin/orders.html")]
struct ListPage {
    css: String,
    search: String,
    status: Option<OrderStatus>,
    counts: [(OrderStatus, u32); 4],
    total: u32,
    rows: Vec<Row>,
}

impl ListPage {
    #[allow(clippy::trivially_copy_pass_by_ref)] // Askama entrega referencias
    fn is_chosen(&self, status: &OrderStatus) -> bool {
        self.status.as_ref() == Some(status)
    }
}

pub async fn list(State(state): State<AppState>, Query(filter): Query<Filter>) -> Result<Html<String>, PageError> {
    let search = filter.q.trim().to_owned();
    let status = filter.estado.parse().ok();
    let orders = state.store.orders(status, &search, SHOWN).await?;
    let counts = state.store.order_counts().await?;
    let page = ListPage {
        css: state.assets.url("app.css"),
        total: counts.iter().map(|(_, count)| count).sum(),
        rows: orders.into_iter().map(|order| Row { placed: format_date(order.created_at), order }).collect(),
        search,
        status,
        counts,
    };
    Ok(Html(page.render()?))
}

/// Un campo de la ficha, con el error que tuvo si se rechazó.
struct Field {
    name: &'static str,
    label: &'static str,
    max: usize,
    value: String,
    error: Option<&'static str>,
}

/// Lo que se vierte de una materia.
struct Pour {
    name: &'static str,
    amount: String,
}

#[derive(Template)]
#[template(path = "admin/order.html")]
struct SheetPage {
    css: String,
    order: Order,
    placed: String,
    perfume: Perfume,
    pours: Vec<Pour>,
    oils: String,
    alcohol: String,
    statuses: [OrderStatus; 4],
    fields: [Field; 5],
    note: String,
}

/// Lo que se escribió en la ficha y no se pudo guardar.
struct Rejected {
    typed: RawDelivery,
    note: String,
    errors: Vec<FieldError>,
}

async fn render_sheet(state: &AppState, number: &str, rejected: Option<Rejected>) -> Result<Html<String>, AppError> {
    let order = state.store.order(number).await?;
    let saved = state.store.formula(&order.formula_code).await?;
    let oils = saved.formula.oil_volume();
    let pours = saved.formula.pours();
    let Rejected { typed, note, errors } = rejected.unwrap_or_else(|| Rejected {
        typed: order.delivery.clone().into(),
        note: order.note.clone(),
        errors: Vec::new(),
    });
    let field = |name, label, max, value| Field {
        name,
        label,
        max,
        value,
        error: errors.iter().find(|error| error.field == name).map(|error| error.message),
    };
    let page = SheetPage {
        css: state.assets.url("app.css"),
        placed: format_date(order.created_at),
        pours: pours.into_iter().map(|(material, ml)| Pour { name: material.name, amount: milliliters(ml) }).collect(),
        oils: milliliters(oils),
        alcohol: milliliters(saved.formula.size.ml() * 100 - oils),
        perfume: saved.into(),
        statuses: OrderStatus::ALL,
        fields: [
            field("customer", "Nombre", 80, typed.customer),
            field("email", "Correo", 254, typed.email),
            field("address", "Dirección", 160, typed.address),
            field("city", "Ciudad", 80, typed.city),
            field("country", "País", 60, typed.country),
        ],
        note,
        order,
    };
    Ok(Html(page.render()?))
}

/// De centésimas a texto: 214 es «2,14 ml».
fn milliliters(hundredths: u32) -> String {
    format!("{},{:02} ml", hundredths / 100, hundredths % 100)
}

pub async fn sheet(State(state): State<AppState>, Path(number): Path<String>) -> Result<Html<String>, PageError> {
    Ok(render_sheet(&state, &number, None).await?)
}

#[derive(Deserialize)]
pub struct StatusForm {
    status: OrderStatus,
}

pub async fn set_status(
    State(state): State<AppState>,
    Path(number): Path<String>,
    headers: HeaderMap,
    Form(form): Form<StatusForm>,
) -> Result<Redirect, PageError> {
    state.store.set_order_status(&number, form.status).await?;
    Ok(back(&headers, &state.config.base_url))
}

#[derive(Deserialize)]
pub struct DetailsForm {
    customer: String,
    email: String,
    address: String,
    city: String,
    country: String,
    note: String,
}

pub async fn correct(
    State(state): State<AppState>,
    Path(number): Path<String>,
    Form(form): Form<DetailsForm>,
) -> Result<Response, PageError> {
    let note = form.note.replace("\r\n", "\n").trim().to_owned();
    if note.chars().count() > MAX_NOTE {
        return Err(AppError::Invalid(format!("La nota admite hasta {MAX_NOTE} caracteres.")).into());
    }
    let DetailsForm { customer, email, address, city, country, .. } = form;
    let typed = RawDelivery { customer, email, address, city, country };
    match Delivery::parse(&typed) {
        Ok(delivery) => {
            state.store.correct_order(&number, &delivery, &note).await?;
            Ok(Redirect::to(&format!("/admin/orders/{number}")).into_response())
        }
        Err(OrderError(errors)) => {
            let page = render_sheet(&state, &number, Some(Rejected { typed, note, errors })).await?;
            Ok((StatusCode::UNPROCESSABLE_ENTITY, page).into_response())
        }
    }
}

pub async fn delete(State(state): State<AppState>, Path(number): Path<String>) -> Result<Redirect, PageError> {
    state.store.delete_order(&number).await?;
    tracing::info!(number, "pedido borrado");
    Ok(Redirect::to("/admin"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volumes_are_written_as_on_a_scale() {
        assert_eq!(milliliters(214), "2,14 ml");
        assert_eq!(milliliters(4_250), "42,50 ml");
        assert_eq!(milliliters(5), "0,05 ml");
    }
}
