//! Tarjeta PNG de cada perfume para redes sociales.

use std::sync::Arc;

use anyhow::Context;
use askama::Template;
use resvg::{
    tiny_skia::{Pixmap, Transform},
    usvg::{Options, Tree, fontdb::Database},
};
use tokio::sync::Semaphore;

use super::{error::AppError, view::Perfume};

const FONT: &[u8] = include_bytes!("../../static/fonts/relente-tarjeta.ttf");
/// Dibujar ocupa un núcleo: se limita cuántas tarjetas se hacen a la vez.
const MAX_CONCURRENT: usize = 2;

#[derive(Template)]
#[template(path = "card.svg")]
struct CardImage {
    perfume: Perfume,
}

#[derive(Clone)]
pub struct CardRenderer {
    options: Arc<Options<'static>>,
    slots: Arc<Semaphore>,
}

impl CardRenderer {
    pub fn new() -> Self {
        let mut fonts = Database::new();
        fonts.load_font_data(FONT.to_vec());
        let family = fonts
            .faces()
            .next()
            .and_then(|face| face.families.first())
            .map_or_else(String::new, |(family, _)| family.clone());
        let options = Options { fontdb: Arc::new(fonts), font_family: family, ..Options::default() };
        Self { options: Arc::new(options), slots: Arc::new(Semaphore::new(MAX_CONCURRENT)) }
    }

    pub async fn render(&self, perfume: Perfume) -> Result<Vec<u8>, AppError> {
        let svg = CardImage { perfume }.render()?;
        let options = Arc::clone(&self.options);
        let _slot = self.slots.acquire().await.map_err(|error| AppError::Internal(error.into()))?;
        tokio::task::spawn_blocking(move || rasterize(&svg, &options))
            .await
            .context("se interrumpió el dibujo de la tarjeta")
            .and_then(|result| result)
            .map_err(AppError::Internal)
    }
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // el SVG mide 1200 × 630
fn rasterize(svg: &str, options: &Options) -> anyhow::Result<Vec<u8>> {
    let tree = Tree::from_str(svg, options).context("la tarjeta no es un SVG válido")?;
    let size = tree.size();
    let mut pixmap = Pixmap::new(size.width() as u32, size.height() as u32).context("tamaño de tarjeta inválido")?;
    resvg::render(&tree, Transform::identity(), &mut pixmap.as_mut());
    pixmap.encode_png().context("no se pudo codificar la tarjeta")
}
