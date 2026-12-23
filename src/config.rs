//! Configuración leída del entorno, revisada una sola vez al arrancar.

use std::{env, net::IpAddr, path::PathBuf};

use anyhow::{Context, bail};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Development,
    Production,
}

#[derive(Clone)]
pub struct Config {
    pub env: AppEnv,
    pub host: IpAddr,
    pub port: u16,
    pub base_url: String,
    pub database_url: String,
    pub admin_password: String,
    /// La clave se generó en este arranque y hay que mostrarla en la terminal.
    pub admin_password_is_temporary: bool,
    pub trust_proxy: bool,
    /// Carpeta que contiene `static/` y `dist/`.
    pub root: PathBuf,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let env = match var("APP_ENV").as_deref() {
            None | Some("development") => AppEnv::Development,
            Some("production") => AppEnv::Production,
            Some(other) => bail!("APP_ENV debe ser development o production, no «{other}»"),
        };
        let port = var("PORT").map_or(Ok(5540), |port| port.parse()).context("PORT no es un puerto válido")?;
        let default_host = if env == AppEnv::Production { "0.0.0.0" } else { "127.0.0.1" };
        let host = var("HOST").as_deref().unwrap_or(default_host).parse().context("HOST no es una IP válida")?;
        let base_url = match (var("BASE_URL"), env) {
            (Some(url), _) => url.trim_end_matches('/').to_owned(),
            (None, AppEnv::Production) => bail!("BASE_URL es obligatoria en producción"),
            (None, AppEnv::Development) => format!("http://localhost:{port}"),
        };
        if !base_url.starts_with("http://") && !base_url.starts_with("https://") {
            bail!("BASE_URL debe empezar con http:// o https://");
        }
        let (admin_password, admin_password_is_temporary) = match (var("ADMIN_PASSWORD"), env) {
            (Some(password), AppEnv::Production) if password.len() < 16 => {
                bail!("ADMIN_PASSWORD debe tener al menos 16 caracteres en producción")
            }
            (Some(password), _) => (password, false),
            (None, AppEnv::Production) => bail!("ADMIN_PASSWORD es obligatoria en producción"),
            (None, AppEnv::Development) => (temporary_password(), true),
        };
        Ok(Self {
            env,
            host,
            port,
            base_url,
            database_url: var("DATABASE_URL").unwrap_or_else(|| "sqlite://data/relente.db".into()),
            admin_password,
            admin_password_is_temporary,
            trust_proxy: var("TRUST_PROXY").is_some_and(|value| value == "true"),
            root: var("APP_ROOT").map_or_else(|| PathBuf::from("."), PathBuf::from),
        })
    }
}

/// Una variable vacía cuenta como ausente.
fn var(name: &str) -> Option<String> {
    env::var(name).ok().map(|value| value.trim().to_owned()).filter(|value| !value.is_empty())
}

fn temporary_password() -> String {
    use rand::{Rng, distr::Alphanumeric};
    rand::rng().sample_iter(Alphanumeric).take(20).map(char::from).collect()
}
