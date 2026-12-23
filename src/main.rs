use std::net::SocketAddr;

use anyhow::Context;
use relente::{
    config::{AppEnv, Config},
    http,
    store::Store,
};
use tokio::net::TcpListener;
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    let config = Config::from_env()?;
    init_tracing(config.env);

    let store = Store::open(&config.database_url).await?;
    let address = SocketAddr::new(config.host, config.port);
    let listener = TcpListener::bind(address)
        .await
        .with_context(|| format!("no se pudo usar el puerto {}: ¿ya hay otro servidor abierto?", config.port))?;

    println!("\n  Relente está abierto en {}", config.base_url);
    if config.admin_password_is_temporary {
        println!(
            "  Panel: {}/admin  (usuario: admin, clave de esta sesión: {})",
            config.base_url, config.admin_password
        );
    }
    println!();

    let app = http::app(config, store.clone())?;
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    store.close().await;
    tracing::info!("servidor cerrado");
    Ok(())
}

fn init_tracing(env: AppEnv) {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("relente=info,tower_http=info"));
    let registry = tracing_subscriber::registry().with(filter);
    match env {
        AppEnv::Production => registry.with(tracing_subscriber::fmt::layer().json()).init(),
        AppEnv::Development => registry.with(tracing_subscriber::fmt::layer().compact()).init(),
    }
}

/// Espera Ctrl+C o, en Linux, la señal que envía el orquestador.
async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            tracing::error!(%error, "no se puede escuchar Ctrl+C");
            std::future::pending::<()>().await;
        }
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(error) => {
                tracing::error!(%error, "no se puede escuchar SIGTERM");
                std::future::pending::<()>().await;
            }
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! { () = ctrl_c => {}, () = terminate => {} }
}
