//! Pruebas de extremo a extremo sobre la aplicación real y una base en memoria.

use std::{net::IpAddr, path::PathBuf, sync::LazyLock};

use axum::{
    Router,
    body::Body,
    http::{Request, Response, StatusCode, header},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use http_body_util::BodyExt;
use relente::{
    config::{AppEnv, Config},
    http,
    store::Store,
};
use serde_json::{Value, json};
use tower::ServiceExt;

const BASE: &str = "http://localhost:5540";
const PASSWORD: &str = "clave-solo-para-pruebas";

/// Carpeta con una interfaz mínima: las pruebas no dependen de `npm run build`.
/// Se escribe una sola vez, porque las pruebas corren en paralelo.
static ROOT: LazyLock<PathBuf> = LazyLock::new(|| {
    let root = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("sitio");
    std::fs::create_dir_all(root.join("dist")).expect("carpeta de prueba");
    std::fs::create_dir_all(root.join("static")).expect("carpeta de prueba");
    std::fs::write(root.join("dist/manifest.json"), r#"{"app.js":"app-1.js","app.css":"app-1.css"}"#)
        .expect("manifiesto");
    std::fs::write(root.join("dist/app-1.js"), "0").expect("archivo");
    root
});

async fn app() -> Router {
    let config = Config {
        env: AppEnv::Development,
        host: IpAddr::from([127, 0, 0, 1]),
        port: 0,
        base_url: BASE.into(),
        database_url: String::new(),
        admin_password: PASSWORD.into(),
        admin_password_is_temporary: false,
        trust_proxy: false,
        root: ROOT.clone(),
    };
    let store = Store::open("sqlite::memory:").await.expect("base en memoria");
    http::app(config, store).expect("aplicación")
}

async fn send(app: &Router, request: Request<Body>) -> Response<Body> {
    app.clone().oneshot(request).await.expect("respuesta")
}

async fn get(app: &Router, path: &str) -> Response<Body> {
    send(app, Request::get(path).body(Body::empty()).expect("solicitud")).await
}

async fn post(app: &Router, path: &str, body: &Value) -> Response<Body> {
    let request = Request::post(path)
        .header(header::CONTENT_TYPE, "application/json")
        .header("sec-fetch-site", "same-origin")
        .body(Body::from(body.to_string()))
        .expect("solicitud");
    send(app, request).await
}

async fn text(response: Response<Body>) -> String {
    let bytes = response.into_body().collect().await.expect("cuerpo").to_bytes();
    String::from_utf8(bytes.to_vec()).expect("texto")
}

async fn body(response: Response<Body>) -> Value {
    serde_json::from_str(&text(response).await).expect("JSON")
}

fn formula() -> Value {
    json!({ "doses": [{ "material": "cedro", "parts": 1 }, { "material": "higo", "parts": 3 }], "strength": "rocio", "size_ml": 50 })
}

fn order(code: &str, key: &str) -> Value {
    json!({
        "formula_code": code,
        "plan": "recarga",
        "delivery": { "customer": "Ana Prueba", "email": "ana@ejemplo.com", "address": "Calle 1", "city": "León", "country": "Nicaragua" },
        "idempotency_key": key,
    })
}

fn as_admin(method: &str, path: &str) -> axum::http::request::Builder {
    let credentials = STANDARD.encode(format!("admin:{PASSWORD}"));
    Request::builder().method(method).uri(path).header(header::AUTHORIZATION, format!("Basic {credentials}"))
}

#[tokio::test]
async fn every_public_page_opens_with_security_headers() {
    let app = app().await;
    for path in ["/", "/laboratorio", "/p/patio-mojado", "/pedido/patio-mojado"] {
        let response = get(&app, path).await;
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        let policy = response.headers()[header::CONTENT_SECURITY_POLICY].to_str().expect("texto").to_owned();
        assert!(policy.contains("script-src 'self'") && !policy.contains("unsafe"), "{path}");
        assert_eq!(response.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert!(text(response).await.contains("/build/app-1.js"), "{path}");
    }
}

#[tokio::test]
async fn unknown_paths_and_codes_show_a_404_page() {
    let app = app().await;
    for path in ["/nada", "/p/NOEXISTE", "/pedido/NOEXISTE"] {
        let response = get(&app, path).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
        assert!(text(response).await.contains("Aquí no hay nada"), "{path}");
    }
}

#[tokio::test]
async fn built_files_are_cached_forever() {
    let response = get(&app().await, "/build/app-1.js").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers()[header::CACHE_CONTROL].to_str().expect("texto").contains("immutable"));
}

#[tokio::test]
async fn a_quote_describes_the_mix() {
    let quote = body(post(&app().await, "/api/quote", &formula()).await).await;
    let shares: Vec<_> =
        quote["shares"].as_array().expect("lista").iter().map(|s| (&s["slug"], &s["percent"])).collect();
    assert_eq!(shares, [(&json!("higo"), &json!(75)), (&json!("cedro"), &json!(25))]);
    assert_eq!(quote["story"], "Empieza con un higo recién abierto y se queda en cedro recién cortado.");
    assert!(quote["refill_cents"].as_u64() < quote["price_cents"].as_u64());
}

#[tokio::test]
async fn impossible_formulas_are_explained() {
    let app = app().await;
    let empty = post(&app, "/api/quote", &json!({ "doses": [], "strength": "rocio", "size_ml": 50 })).await;
    assert_eq!(empty.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body(empty).await["error"]["message"], "Elige al menos una materia.");
    let size = post(
        &app,
        "/api/quote",
        &json!({ "doses": [{ "material": "higo", "parts": 1 }], "strength": "rocio", "size_ml": 7 }),
    )
    .await;
    assert_eq!(size.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn a_saved_perfume_has_a_page_and_escapes_its_name() {
    let app = app().await;
    let saved = post(&app, "/api/formulas", &json!({ "name": "Ana & Luis", "formula": formula() })).await;
    assert_eq!(saved.status(), StatusCode::CREATED);
    let code = body(saved).await["code"].as_str().expect("código").to_owned();
    let page = text(get(&app, &format!("/p/{code}")).await).await;
    assert!(page.contains("<h1>Ana &#38; Luis</h1>"), "el nombre debe ir escapado");
    assert!(page.contains(&format!("{BASE}/p/{code}/tarjeta.png")));
}

#[tokio::test]
async fn the_share_card_is_a_png() {
    let response = get(&app().await, "/p/finca/tarjeta.png").await;
    assert_eq!(response.headers()[header::CONTENT_TYPE], "image/png");
    let bytes = response.into_body().collect().await.expect("cuerpo").to_bytes();
    assert!(bytes.starts_with(b"\x89PNG") && bytes.len() > 10_000);
}

#[tokio::test]
async fn retrying_an_order_does_not_duplicate_it() {
    let app = app().await;
    let request = order("finca", "clave-de-reintento-1");
    let first = body(post(&app, "/api/orders", &request).await).await;
    let second = body(post(&app, "/api/orders", &request).await).await;
    assert_eq!(first["number"], second["number"]);
    let panel = text(send(&app, as_admin("GET", "/admin").body(Body::empty()).expect("solicitud")).await).await;
    assert_eq!(panel.matches("<th scope=\"row\">RL-").count(), 1);
}

#[tokio::test]
async fn an_incomplete_order_lists_each_field() {
    let mut request = order("finca", "clave-de-reintento-2");
    request["delivery"]["email"] = json!("ana");
    request["delivery"]["city"] = json!("");
    let response = post(&app().await, "/api/orders", &request).await;
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let fields: Vec<_> =
        body(response).await["error"]["fields"].as_array().expect("lista").iter().map(|f| f["field"].clone()).collect();
    assert_eq!(fields, ["city", "email"]);
}

#[tokio::test]
async fn other_sites_cannot_save_or_order() {
    let app = app().await;
    for (path, payload) in [
        ("/api/formulas", json!({ "name": "Ajeno", "formula": formula() })),
        ("/api/orders", order("finca", "clave-de-reintento-3")),
    ] {
        let request = Request::post(path)
            .header(header::CONTENT_TYPE, "application/json")
            .header("sec-fetch-site", "cross-site")
            .body(Body::from(payload.to_string()))
            .expect("solicitud");
        assert_eq!(send(&app, request).await.status(), StatusCode::FORBIDDEN, "{path}");
    }
}

#[tokio::test]
async fn the_panel_needs_the_password_and_updates_orders() {
    let app = app().await;
    let denied = get(&app, "/admin").await;
    assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
    assert!(denied.headers().contains_key(header::WWW_AUTHENTICATE));

    let number = body(post(&app, "/api/orders", &order("finca", "clave-de-reintento-4")).await).await["number"]
        .as_str()
        .expect("número")
        .to_owned();
    let path = format!("/admin/orders/{number}/status");
    let form = |site: &str| {
        as_admin("POST", &path)
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .header("sec-fetch-site", site)
            .body(Body::from("status=enviado"))
            .expect("solicitud")
    };
    assert_eq!(send(&app, form("cross-site")).await.status(), StatusCode::FORBIDDEN);
    assert_eq!(send(&app, form("same-origin")).await.status(), StatusCode::SEE_OTHER);
    let panel = send(&app, as_admin("GET", "/admin").body(Body::empty()).expect("solicitud")).await;
    assert_eq!(panel.headers()[header::CACHE_CONTROL], "no-store");
    assert!(text(panel).await.contains(r#"<option value="enviado" selected>"#));
}

#[tokio::test]
async fn too_many_saves_are_slowed_down() {
    let app = app().await;
    let mut last = StatusCode::OK;
    for _ in 0..12 {
        last = post(&app, "/api/formulas", &json!({ "name": "Prueba", "formula": formula() })).await.status();
    }
    assert_eq!(last, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn oversized_bodies_are_rejected() {
    let huge = json!({ "name": "a".repeat(40_000), "formula": formula() });
    let response = post(&app().await, "/api/formulas", &huge).await;
    assert!(response.status().is_client_error());
}
