//! Nombres con huella que genera la compilación de la interfaz.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

use anyhow::Context;

type Names = HashMap<String, String>;

#[derive(Debug)]
pub struct Assets {
    names: Names,
    /// En desarrollo se relee el manifiesto en cada página, para recompilar la
    /// interfaz sin reiniciar el servidor.
    live: Option<PathBuf>,
}

impl Assets {
    pub fn load(dist: &Path, live: bool) -> anyhow::Result<Self> {
        let path = dist.join("manifest.json");
        let names = read(&path)?;
        for name in ["app.js", "app.css"] {
            anyhow::ensure!(names.contains_key(name), "dist/manifest.json no incluye {name}");
        }
        Ok(Self { names, live: live.then_some(path) })
    }

    pub fn url(&self, name: &str) -> String {
        let fresh = self.live.as_deref().and_then(|path| read(path).ok());
        let file = fresh.as_ref().unwrap_or(&self.names).get(name).map_or(name, String::as_str);
        format!("/build/{file}")
    }
}

fn read(path: &Path) -> anyhow::Result<Names> {
    let text =
        fs::read_to_string(path).with_context(|| format!("falta {} (ejecuta «npm run build»)", path.display()))?;
    serde_json::from_str(&text).context("dist/manifest.json no se puede leer")
}
