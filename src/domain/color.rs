//! Mezcla de colores en `OKLab`.
//!
//! Promediar RGB ensucia los tonos: rojo y verde dan un marrón apagado.
//! `OKLab` es perceptualmente uniforme, así que la mezcla se ve como un líquido.

use std::fmt;

use serde::{Serialize, Serializer};

/// Croma mínimo de una mezcla: por debajo el frasco parece agua sucia.
const MIN_CHROMA: f32 = 0.085;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

impl fmt::Display for Rgb {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

impl Serialize for Rgb {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

#[derive(Debug, Clone, Copy)]
struct Oklab {
    l: f32,
    a: f32,
    b: f32,
}

// Los coeficientes y los nombres r, g, b, l, m, s son los de la definición de OKLab.
#[allow(clippy::many_single_char_names)]
impl From<Rgb> for Oklab {
    fn from(Rgb(r, g, b): Rgb) -> Self {
        let (r, g, b) = (to_linear(r), to_linear(g), to_linear(b));
        let l = (0.412_221_46 * r + 0.536_332_55 * g + 0.051_445_995 * b).cbrt();
        let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
        let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
        Self {
            l: 0.210_454_26 * l + 0.793_617_8 * m - 0.004_072_047 * s,
            a: 1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s,
            b: 0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s,
        }
    }
}

impl From<Oklab> for Rgb {
    fn from(Oklab { l, a, b }: Oklab) -> Self {
        let l_ = (l + 0.396_337_78 * a + 0.215_803_76 * b).powi(3);
        let m_ = (l - 0.105_561_346 * a - 0.063_854_17 * b).powi(3);
        let s_ = (l - 0.089_484_18 * a - 1.291_485_5 * b).powi(3);
        Self(
            to_srgb(4.076_741_7 * l_ - 3.307_711_6 * m_ + 0.230_969_94 * s_),
            to_srgb(-1.268_438 * l_ + 2.609_757_4 * m_ - 0.341_319_38 * s_),
            to_srgb(-0.004_196_086_3 * l_ - 0.703_418_6 * m_ + 1.707_614_7 * s_),
        )
    }
}

fn to_linear(channel: u8) -> f32 {
    let c = f32::from(channel) / 255.0;
    if c <= 0.040_45 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // acotado a 0..=255
fn to_srgb(linear: f32) -> u8 {
    let c = if linear <= 0.003_130_8 { linear * 12.92 } else { 1.055 * linear.powf(1.0 / 2.4) - 0.055 };
    (c.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Mezcla colores según su peso. Una lista vacía o sin peso da un gris neutro.
pub fn blend(parts: impl IntoIterator<Item = (Rgb, u8)>) -> Rgb {
    let (mut sum, mut total) = (Oklab { l: 0.0, a: 0.0, b: 0.0 }, 0.0);
    for (color, weight) in parts {
        let (lab, w) = (Oklab::from(color), f32::from(weight));
        sum = Oklab { l: sum.l + lab.l * w, a: sum.a + lab.a * w, b: sum.b + lab.b * w };
        total += w;
    }
    if total == 0.0 {
        return Rgb(128, 128, 128);
    }
    let mut mix = Oklab { l: sum.l / total, a: sum.a / total, b: sum.b / total };
    let chroma = mix.a.hypot(mix.b);
    if chroma > 0.012 && chroma < MIN_CHROMA {
        let boost = MIN_CHROMA / chroma;
        mix.a *= boost;
        mix.b *= boost;
    }
    mix.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_single_color_survives_the_round_trip() {
        let fig = Rgb(200, 40, 90);
        let mixed = blend([(fig, 3)]);
        for (a, b) in [(mixed.0, fig.0), (mixed.1, fig.1), (mixed.2, fig.2)] {
            assert!(a.abs_diff(b) <= 1, "{mixed} debería ser {fig}");
        }
    }

    #[test]
    fn the_heavier_color_dominates() {
        let (red, blue) = (Rgb(220, 30, 30), Rgb(30, 60, 220));
        let mostly_red = blend([(red, 5), (blue, 1)]);
        assert!(mostly_red.0 > mostly_red.2);
    }

    #[test]
    fn an_empty_mix_is_neutral_instead_of_nan() {
        assert_eq!(blend([]), Rgb(128, 128, 128));
    }

    #[test]
    fn colors_are_written_as_css_hex() {
        assert_eq!(Rgb(5, 160, 255).to_string(), "#05a0ff");
    }
}
