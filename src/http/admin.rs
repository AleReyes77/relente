//! Panel privado de pedidos, con autenticación básica sobre HTTPS.

use askama::Template;
use axum::{
    Form,
    extract::{Path, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{Html, IntoResponse, Redirect, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use subtle::ConstantTimeEq;
use time::{OffsetDateTime, macros::format_description};

use super::{
    AppState,
    error::{AppError, PageError},
    security::is_same_site,
    view::filters,
};
use crate::domain::{Order, OrderStatus};

const USER: &str = "admin";
const SHOWN_ORDERS: u32 = 200;

pub async fn require_password(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if !is_admin(request.headers(), &state.config.admin_password) {
        let challenge = HeaderValue::from_static("Basic realm=\"Relente\", charset=\"UTF-8\"");
        return (StatusCode::UNAUTHORIZED, [(header::WWW_AUTHENTICATE, challenge)], "Acceso restringido.")
            .into_response();
    }
    let mut response = next.run(request).await;
    // Contiene datos de clientes: nada de copias en cachés intermedias.
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn is_admin(headers: &HeaderMap, password: &str) -> bool {
    let given = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Basic "))
        .and_then(|encoded| STANDARD.decode(encoded).ok())
        .unwrap_or_default();
    // Comparación de tiempo constante: no revela cuántos caracteres acertó.
    given.ct_eq(format!("{USER}:{password}").as_bytes()).into()
}

struct Row {
    order: Order,
    placed: String,
}

#[derive(Template)]
#[template(path = "admin.html")]
struct AdminPage {
    css: String,
    rows: Vec<Row>,
    statuses: [OrderStatus; 4],
    pending: usize,
}

pub async fn orders(State(state): State<AppState>) -> Result<Html<String>, PageError> {
    let rows: Vec<Row> = state
        .store
        .recent_orders(SHOWN_ORDERS)
        .await?
        .into_iter()
        .map(|order| Row { placed: format_date(order.created_at), order })
        .collect();
    let pending = rows.iter().filter(|row| row.order.status == OrderStatus::Pendiente).count();
    let page = AdminPage { css: state.assets.url("app.css"), rows, statuses: OrderStatus::ALL, pending };
    Ok(Html(page.render()?))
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
    if !is_same_site(&headers, &state.config.base_url) {
        return Err(AppError::CrossSite.into());
    }
    state.store.set_order_status(&number, form.status).await?;
    Ok(Redirect::to("/admin"))
}

fn format_date(timestamp: i64) -> String {
    let format = format_description!("[day]/[month]/[year] [hour]:[minute] UTC");
    OffsetDateTime::from_unix_timestamp(timestamp).ok().and_then(|date| date.format(&format).ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_exact_credentials_open_the_panel() {
        let with = |credentials: &str| {
            let mut headers = HeaderMap::new();
            let value = format!("Basic {}", STANDARD.encode(credentials));
            headers.insert(header::AUTHORIZATION, value.parse().expect("cabecera"));
            headers
        };
        assert!(is_admin(&with("admin:clave-de-prueba"), "clave-de-prueba"));
        assert!(!is_admin(&with("admin:clave-de-prueb"), "clave-de-prueba"));
        assert!(!is_admin(&with("otra:clave-de-prueba"), "clave-de-prueba"));
        assert!(!is_admin(&HeaderMap::new(), "clave-de-prueba"));
    }

    #[test]
    fn dates_are_readable() {
        assert_eq!(format_date(0), "01/01/1970 00:00 UTC");
    }
}
