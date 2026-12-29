//! Rutas, capas y estado compartido del servidor.

mod admin;
mod api;
mod assets;
mod card;
mod error;
mod limit;
mod pages;
mod security;
mod view;

use std::{sync::Arc, time::Duration};

use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::{HeaderName, HeaderValue, Request, StatusCode, header},
    middleware,
    routing::{get, post},
};
use tower::ServiceBuilder;
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::CompressionLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    services::ServeDir,
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

use crate::{
    config::{AppEnv, Config},
    store::Store,
};
use assets::Assets;
use card::CardRenderer;
use limit::RateLimit;

const BODY_LIMIT: usize = 16 * 1024;
const REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");

#[derive(Clone)]
pub struct AppState {
    config: Arc<Config>,
    store: Store,
    assets: Arc<Assets>,
    cards: CardRenderer,
}

/// Arma la aplicación completa. Las pruebas usan esta misma función.
pub fn app(config: Config, store: Store) -> anyhow::Result<Router> {
    let state = AppState {
        assets: Arc::new(Assets::load(&config.root.join("dist"), config.env == AppEnv::Development)?),
        cards: CardRenderer::new(),
        config: Arc::new(config),
        store,
    };
    let config = &state.config;

    // Cotizar ocurre en cada ajuste del laboratorio; guardar, muy de vez en cuando.
    // Consultar un pedido va con los lentos: así no se pueden probar números al azar.
    let read_limit = RateLimit::per_minute(240, 60, config.trust_proxy);
    let write_limit = RateLimit::per_minute(20, 8, config.trust_proxy);
    let admin_limit = RateLimit::per_minute(120, 40, config.trust_proxy);

    let writes = Router::new()
        .route("/api/formulas", post(api::save_formula))
        .route("/api/orders", post(api::place_order))
        .route("/api/orders/find", post(api::find_order))
        .route_layer(middleware::from_fn_with_state(write_limit, limit::enforce));
    let reads = Router::new()
        .route("/api/quote", post(api::quote))
        .route("/api/formulas/{code}", get(api::formula))
        .route("/p/{code}/tarjeta.png", get(pages::card))
        .route_layer(middleware::from_fn_with_state(read_limit, limit::enforce));
    let admin = Router::new()
        .route("/admin", get(admin::orders::list))
        .route("/admin/orders/{number}", get(admin::orders::sheet))
        .route("/admin/orders/{number}/status", post(admin::orders::set_status))
        .route("/admin/orders/{number}/details", post(admin::orders::correct))
        .route("/admin/orders/{number}/delete", post(admin::orders::delete))
        .route("/admin/materials", get(admin::materials::list))
        .route("/admin/materials/{slug}", post(admin::materials::set))
        .route_layer(middleware::from_fn_with_state(state.clone(), admin::guard))
        .route_layer(middleware::from_fn_with_state(admin_limit, limit::enforce));
    let site = Router::new()
        .route("/", get(pages::home))
        .route("/laboratorio", get(pages::lab))
        .route("/p/{code}", get(pages::perfume))
        .route("/pedido/{code}", get(pages::order))
        .route("/seguimiento", get(pages::tracking))
        .route("/robots.txt", get(pages::robots))
        .route("/sitemap.xml", get(pages::sitemap))
        .route("/health/live", get(|| async { "ok" }))
        .route("/health/ready", get(pages::ready));

    let router = Router::new()
        .merge(site)
        .merge(reads)
        .merge(writes)
        .merge(admin)
        .fallback(pages::not_found)
        .layer(CompressionLayer::new())
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        // `dist/` lleva la huella en el nombre: puede guardarse para siempre.
        .nest_service("/build", files(&config.root.join("dist"), "public, max-age=31536000, immutable"))
        .nest_service("/static", files(&config.root.join("static"), "public, max-age=86400"))
        .layer(
            ServiceBuilder::new()
                .layer(SetRequestIdLayer::new(REQUEST_ID, MakeRequestUuid))
                .layer(TraceLayer::new_for_http().make_span_with(|request: &Request<_>| {
                    let id = request.headers().get(&REQUEST_ID).and_then(|id| id.to_str().ok()).unwrap_or("-");
                    // Solo la ruta: la consulta podría traer datos personales.
                    tracing::info_span!("http", method = %request.method(), path = request.uri().path(), id)
                }))
                .layer(PropagateRequestIdLayer::new(REQUEST_ID))
                .layer(middleware::from_fn_with_state(state.clone(), security::headers))
                .layer(CatchPanicLayer::new())
                .layer(TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, Duration::from_secs(15))),
        )
        .with_state(state);
    Ok(router)
}

type Files = tower_http::set_header::SetResponseHeader<ServeDir, HeaderValue>;

fn files(folder: &std::path::Path, cache: &'static str) -> Files {
    use tower::Layer;
    let serve = ServeDir::new(folder).precompressed_br().precompressed_gzip().append_index_html_on_directories(false);
    SetResponseHeaderLayer::if_not_present(header::CACHE_CONTROL, HeaderValue::from_static(cache)).layer(serve)
}
