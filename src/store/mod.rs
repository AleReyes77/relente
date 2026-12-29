//! Persistencia en `SQLite`.

mod formulas;
mod materials;
mod orders;

use std::{str::FromStr, time::Duration};

use anyhow::Context;
use rand::Rng;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions, SqliteSynchronous};

pub use formulas::SavedFormula;

/// Sin 0/O ni 1/I/L: los códigos se leen en voz alta y se copian a mano.
const CODE_ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("no existe")]
    NotFound,
    #[error("un dato guardado no se puede leer: {0}")]
    Corrupt(String),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

#[derive(Debug, Clone)]
pub struct Store {
    pool: SqlitePool,
}

impl Store {
    /// Abre la base, aplica las migraciones y carga las fórmulas de la casa.
    pub async fn open(url: &str) -> anyhow::Result<Self> {
        let options = SqliteConnectOptions::from_str(url)
            .context("DATABASE_URL no es válida")?
            .create_if_missing(true)
            .foreign_keys(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(5))
            // Lo borrado se sobrescribe con ceros: no quedan datos de clientes en el archivo.
            .pragma("secure_delete", "ON");
        let in_memory = url.contains(":memory:");
        if !in_memory && let Some(folder) = options.get_filename().parent() {
            std::fs::create_dir_all(folder).context("no se pudo crear la carpeta de datos")?;
        }
        // Una base en memoria vive dentro de su conexión: con más de una,
        // cada consulta podría ver una base distinta.
        let connections = if in_memory { 1 } else { 8 };
        let pool = SqlitePoolOptions::new()
            .max_connections(connections)
            .acquire_timeout(Duration::from_secs(5))
            .connect_with(options)
            .await
            .context("no se pudo abrir la base de datos")?;
        sqlx::migrate!().run(&pool).await.context("falló una migración")?;
        let store = Self { pool };
        store.seed_house_formulas().await.context("no se pudieron cargar las fórmulas de la casa")?;
        Ok(store)
    }

    pub async fn ping(&self) -> Result<(), StoreError> {
        sqlx::query("SELECT 1").execute(&self.pool).await?;
        Ok(())
    }

    /// Cierra las conexiones para que `SQLite` consolide el WAL.
    pub async fn close(&self) {
        self.pool.close().await;
    }
}

fn random_code(length: usize) -> String {
    let mut rng = rand::rng();
    (0..length).map(|_| char::from(CODE_ALPHABET[rng.random_range(0..CODE_ALPHABET.len())])).collect()
}

fn now() -> i64 {
    time::OffsetDateTime::now_utc().unix_timestamp()
}

fn is_unique_violation(error: &sqlx::Error) -> bool {
    error.as_database_error().is_some_and(sqlx::error::DatabaseError::is_unique_violation)
}
