//! Panel privado del taller, con autenticación básica sobre HTTPS.

pub mod materials;
pub mod orders;

use axum::{
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Redirect, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use subtle::ConstantTimeEq;

use super::{
    AppState,
    error::{AppError, PageError},
    security::is_same_site,
};

const USER: &str = "admin";

/// La puerta de todo el panel: pide la clave y rechaza envíos de otros sitios.
pub async fn guard(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if !is_admin(request.headers(), &state.config.admin_password) {
        let challenge = HeaderValue::from_static("Basic realm=\"Relente\", charset=\"UTF-8\"");
        return (StatusCode::UNAUTHORIZED, [(header::WWW_AUTHENTICATE, challenge)], "Acceso restringido.")
            .into_response();
    }
    if !request.method().is_safe() && !is_same_site(request.headers(), &state.config.base_url) {
        return PageError::from(AppError::CrossSite).into_response();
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

/// Regresa a la página del panel de donde vino el envío, con su búsqueda intacta.
fn back(headers: &HeaderMap, base_url: &str) -> Redirect {
    let from = headers.get(header::REFERER).and_then(|value| value.to_str().ok());
    let path = from.and_then(|url| url.strip_prefix(base_url)).filter(|path| path.starts_with("/admin"));
    Redirect::to(path.unwrap_or("/admin"))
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
    fn going_back_never_leaves_the_panel() {
        let target = |referer: &'static str| {
            let headers = HeaderMap::from_iter([(header::REFERER, HeaderValue::from_static(referer))]);
            let response = back(&headers, "https://relente.test").into_response();
            response.headers()[header::LOCATION].to_str().expect("texto").to_owned()
        };
        assert_eq!(target("https://relente.test/admin?q=ana"), "/admin?q=ana");
        assert_eq!(target("https://relente.test.otro.com/admin"), "/admin");
        assert_eq!(target("https://otro.test/admin?q=ana"), "/admin");
    }
}
