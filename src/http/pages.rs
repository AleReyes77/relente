use std::collections::HashSet;

use askama::Template;
use axum::{
    extract::{Path, State},
    http::{StatusCode, header},
    response::{Html, IntoResponse, Response},
};
use serde::Serialize;

use super::{
    AppState,
    error::{AppError, PageError},
    view::{Perfume, Shell, StageGroup, embed_json, filters, materials_by_stage},
};
use crate::domain::{CATALOG, Formula, Material, Plan, Size, Strength};

type Page = Result<Html<String>, PageError>;

#[derive(Template)]
#[template(path = "home.html")]
struct HomePage {
    shell: Shell,
    data: String,
    /// Las seis materias que cuentan el recorrido, en el orden de la noche.
    journey: Vec<&'static Material>,
    house: Vec<Perfume>,
    from_cents: u32,
    from_refill_cents: u32,
}

const JOURNEY: [&str; 6] = ["lluvia", "higo", "rosa", "cafe", "humo", "ceniza"];

pub async fn home(State(state): State<AppState>) -> Page {
    #[derive(Serialize)]
    struct Data<'a> {
        journey: &'a [&'static Material],
        house: &'a [Perfume],
    }
    let journey: Vec<_> = JOURNEY.iter().filter_map(|slug| Material::find(slug)).collect();
    let house: Vec<Perfume> = state.store.house_formulas().await?.into_iter().map(Perfume::from).collect();
    let data = embed_json(&Data { journey: &journey, house: &house })?;
    let shell = Shell::new(
        &state,
        "inicio",
        "/",
        "Relente, perfume hecho a tu medida",
        "Elige hasta tres materias, mira cómo cambia el frasco y recibe un perfume con tu nombre grabado.",
    );
    let from_cents = Formula::starting_price_cents();
    let from_refill_cents = Plan::Recarga.total_cents(from_cents);
    render(&HomePage { shell, data, journey, house, from_cents, from_refill_cents })
}

#[derive(Template)]
#[template(path = "lab.html")]
struct LabPage {
    shell: Shell,
    data: String,
    stages: Vec<StageGroup>,
    strengths: [Strength; 3],
    sizes: [Size; 3],
}

pub async fn lab(State(state): State<AppState>) -> Page {
    #[derive(Serialize)]
    struct Data<'a> {
        materials: &'static [Material],
        sold_out: &'a HashSet<String>,
        house: Vec<Perfume>,
    }
    let house = state.store.house_formulas().await?.into_iter().map(Perfume::from).collect();
    let sold_out = state.store.sold_out().await?;
    let data = embed_json(&Data { materials: &CATALOG, sold_out: &sold_out, house })?;
    let shell = Shell::new(
        &state,
        "laboratorio",
        "/laboratorio",
        "Crea tu perfume en Relente",
        "Mezcla hasta tres de nuestras doce materias, elige la intensidad y graba tu nombre en el frasco.",
    );
    render(&LabPage { shell, data, stages: materials_by_stage(&sold_out), strengths: Strength::ALL, sizes: Size::ALL })
}

#[derive(Template)]
#[template(path = "perfume.html")]
struct PerfumePage {
    shell: Shell,
    data: String,
    perfume: Perfume,
}

pub async fn perfume(State(state): State<AppState>, Path(code): Path<String>) -> Page {
    let perfume = Perfume::from(state.store.formula(&code).await?);
    let mut shell = Shell::new(
        &state,
        "perfume",
        &format!("/p/{}", perfume.code),
        &format!("«{}», un perfume de Relente", perfume.name),
        &perfume.quote.story,
    );
    shell.card = format!("{}/p/{}/tarjeta.png", state.config.base_url, perfume.code);
    shell.indexed = false;
    render(&PerfumePage { shell, data: embed_json(&perfume)?, perfume })
}

#[derive(Template)]
#[template(path = "order.html")]
struct OrderPage {
    shell: Shell,
    data: String,
    perfume: Perfume,
    /// Por qué no se puede pedir ahora mismo, si lleva algo agotado.
    unavailable: Option<String>,
}

pub async fn order(State(state): State<AppState>, Path(code): Path<String>) -> Page {
    let saved = state.store.formula(&code).await?;
    let sold_out = state.store.sold_out().await?;
    let unavailable = saved.formula.ensure_available(&sold_out).err().map(|error| error.to_string());
    let perfume = Perfume::from(saved);
    let mut shell = Shell::new(
        &state,
        "pedido",
        &format!("/pedido/{}", perfume.code),
        &format!("Pedir «{}» en Relente", perfume.name),
        "Elige una compra única o la recarga cada dos meses.",
    );
    shell.indexed = false;
    render(&OrderPage { shell, data: embed_json(&perfume)?, perfume, unavailable })
}

#[derive(Template)]
#[template(path = "tracking.html")]
struct TrackingPage {
    shell: Shell,
}

pub async fn tracking(State(state): State<AppState>) -> Page {
    let shell = Shell::new(
        &state,
        "seguimiento",
        "/seguimiento",
        "Consulta tu pedido en Relente",
        "Escribe tu número de pedido y tu correo para saber en qué va tu perfume.",
    );
    render(&TrackingPage { shell })
}

/// Imagen que aparece al compartir el enlace de un perfume.
pub async fn card(State(state): State<AppState>, Path(code): Path<String>) -> Result<Response, AppError> {
    let perfume = Perfume::from(state.store.formula(&code).await?);
    let png = state.cards.render(perfume).await?;
    // Una fórmula guardada no cambia, así que su tarjeta tampoco.
    let headers = [(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "public, max-age=604800")];
    Ok((headers, png).into_response())
}

pub async fn robots(State(state): State<AppState>) -> String {
    let base = &state.config.base_url;
    format!("User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /pedido/\n\nSitemap: {base}/sitemap.xml\n")
}

pub async fn sitemap(State(state): State<AppState>) -> impl IntoResponse {
    let base = &state.config.base_url;
    let body = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\
         <url><loc>{base}/</loc></url><url><loc>{base}/laboratorio</loc></url></urlset>\n"
    );
    ([(header::CONTENT_TYPE, "application/xml")], body)
}

pub async fn ready(State(state): State<AppState>) -> Result<&'static str, StatusCode> {
    state.store.ping().await.map(|()| "ok").map_err(|error| {
        tracing::error!(%error, "la base de datos no responde");
        StatusCode::SERVICE_UNAVAILABLE
    })
}

pub async fn not_found() -> PageError {
    AppError::NotFound.into()
}

fn render(page: &impl Template) -> Page {
    Ok(Html(page.render()?))
}
