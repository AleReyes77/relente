//! Qué materias se pueden elegir hoy.

use askama::Template;
use axum::{
    Form,
    extract::{Path, State},
    response::{Html, Redirect},
};
use serde::Deserialize;

use crate::{
    domain::Material,
    http::{
        AppState,
        error::{AppError, PageError},
        view::{StageGroup, materials_by_stage},
    },
};

#[derive(Template)]
#[template(path = "admin/materials.html")]
struct MaterialsPage {
    css: String,
    stages: Vec<StageGroup>,
}

pub async fn list(State(state): State<AppState>) -> Result<Html<String>, PageError> {
    let stages = materials_by_stage(&state.store.sold_out().await?);
    Ok(Html(MaterialsPage { css: state.assets.url("app.css"), stages }.render()?))
}

#[derive(Deserialize)]
pub struct StockForm {
    sold_out: bool,
}

pub async fn set(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Form(form): Form<StockForm>,
) -> Result<Redirect, PageError> {
    let material = Material::find(&slug).ok_or(AppError::NotFound)?;
    state.store.set_sold_out(material, form.sold_out).await?;
    tracing::info!(material = material.slug, sold_out = form.sold_out, "cambió la disponibilidad");
    Ok(Redirect::to("/admin/materials"))
}
