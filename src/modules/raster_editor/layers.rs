//! Bounded straight-RGBA layer stack for the raster editor.
//!
//! The native adapter owns IDs for persistent assets; these values contain
//! only the resolved pixels for one render/mutation, never file paths.
use std::collections::HashSet;

pub const MAX_SIDE: u32 = 4096;
pub const MAX_PIXELS: usize = 12_000_000;
pub const MAX_LAYERS: usize = 16;
pub const MAX_LAYER_BYTES: usize = 128 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BlendMode {
    #[default]
    Normal,
    Multiply,
    Screen,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RasterLayer {
    pub id: String,
    pub name: String,
    pub visible: bool,
    pub opacity: u8,
    pub blend: BlendMode,
    pub pixels: Vec<u8>,
}

impl RasterLayer {
    pub fn empty(id: String, name: String, width: u32, height: u32) -> Result<Self, String> {
        check_label(&id, &name)?;
        let len = rgba_len(width, height)?;
        Ok(Self {
            id,
            name,
            visible: true,
            opacity: 255,
            blend: BlendMode::Normal,
            pixels: zeroed(len)?,
        })
    }
}

/// A valid document may have temporarily zero layers. Every existing layer
/// covers the same canvas and carries exactly four bytes per pixel.
pub fn rgba_len(width: u32, height: u32) -> Result<usize, String> {
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err("Размер холста должен быть от 1 до 4096 пикселей по каждой стороне.".into());
    }
    let pixels = (width as usize)
        .checked_mul(height as usize)
        .filter(|&n| n <= MAX_PIXELS)
        .ok_or("На холсте может быть не больше 12 миллионов пикселей.")?;
    pixels
        .checked_mul(4)
        .ok_or_else(|| "Размер пикселей вне допустимого диапазона.".into())
}

pub(super) fn zeroed(len: usize) -> Result<Vec<u8>, String> {
    let mut buffer = Vec::new();
    buffer
        .try_reserve_exact(len)
        .map_err(|_| "Не хватает памяти для пикселей FNS.")?;
    buffer.resize(len, 0);
    Ok(buffer)
}

fn check_label(id: &str, name: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        || name.len() > 256
        || name.chars().any(char::is_control)
    {
        return Err("Недопустимый идентификатор или название слоя.".into());
    }
    Ok(())
}

pub fn validate_layers(width: u32, height: u32, layers: &[RasterLayer]) -> Result<(), String> {
    let len = rgba_len(width, height)?;
    if layers.len() > MAX_LAYERS {
        return Err("В редакторе может быть не больше 16 слоёв.".into());
    }
    if len
        .checked_mul(layers.len())
        .is_none_or(|n| n > MAX_LAYER_BYTES)
    {
        return Err("Слои проекта превышают общий лимит 128 МиБ.".into());
    }
    let mut ids = HashSet::with_capacity(layers.len());
    for layer in layers {
        check_label(&layer.id, &layer.name)?;
        if !ids.insert(layer.id.as_str()) || layer.pixels.len() != len {
            return Err(
                "Размер слоя не соответствует холсту или идентификатор повторяется.".into(),
            );
        }
    }
    Ok(())
}

#[inline]
fn rounded(numerator: u64, denominator: u64) -> u8 {
    ((numerator + denominator / 2) / denominator) as u8
}

/// Blend one straight sRGB pixel with the W3C source-over expression.
///
/// Effective source alpha is A_s * opacity. The blend function contributes
/// only where source AND backdrop have coverage. Integer numerators preserve
/// order of operations without quantizing that effective alpha twice.
#[inline]
pub(super) fn blend_pixel(dst: &mut [u8], src: &[u8], opacity: u8, blend: BlendMode) {
    if src[3] == 0 || opacity == 0 {
        return;
    }
    if blend == BlendMode::Normal && src[3] == 255 && opacity == 255 {
        dst.copy_from_slice(src);
        return;
    }
    let source = u64::from(src[3]) * u64::from(opacity);
    if dst[3] == 0 {
        let alpha = rounded(source, 255);
        if alpha != 0 {
            dst[..3].copy_from_slice(&src[..3]);
            dst[3] = alpha;
        }
        return;
    }
    let backdrop = u64::from(dst[3]);
    const SCALE: u64 = 255 * 255;
    let retained = backdrop * (SCALE - source);
    let exposed = source * (255 - backdrop);
    let mixed = source * backdrop;
    let alpha = retained + exposed + mixed;
    for channel in 0..3 {
        let b = u64::from(dst[channel]);
        let s = u64::from(src[channel]);
        let f = match blend {
            BlendMode::Normal => s * 255,
            BlendMode::Multiply => b * s,
            BlendMode::Screen => (b + s) * 255 - b * s,
        };
        dst[channel] = rounded((b * retained + s * exposed) * 255 + f * mixed, alpha * 255);
    }
    dst[3] = rounded(alpha, SCALE);
}

/// Layer order is bottom to top. Invisible layers and zero opacity do not
/// contribute, but still must have valid IDs and dimensions.
pub fn composite(width: u32, height: u32, layers: &[RasterLayer]) -> Result<Vec<u8>, String> {
    validate_layers(width, height, layers)?;
    let mut pixels = zeroed(rgba_len(width, height)?)?;
    for layer in layers.iter().filter(|l| l.visible && l.opacity != 0) {
        for (dst, src) in pixels.chunks_exact_mut(4).zip(layer.pixels.chunks_exact(4)) {
            blend_pixel(dst, src, layer.opacity, layer.blend);
        }
    }
    Ok(pixels)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tile(id: &str, color: [u8; 4], mode: BlendMode, opacity: u8) -> RasterLayer {
        RasterLayer {
            id: id.into(),
            name: format!("Слой {id}"),
            visible: true,
            opacity,
            blend: mode,
            pixels: color.to_vec(),
        }
    }

    #[test]
    fn exact_modes_on_opaque_pixels_follow_bottom_to_top_order() {
        let back = tile("back", [128, 64, 32, 255], BlendMode::Normal, 255);
        let mut top = tile("top", [96, 128, 192, 255], BlendMode::Multiply, 255);
        assert_eq!(
            composite(1, 1, &[back.clone(), top.clone()]).unwrap(),
            [48, 32, 24, 255]
        );
        top.blend = BlendMode::Screen;
        assert_eq!(
            composite(1, 1, &[back.clone(), top.clone()]).unwrap(),
            [176, 160, 200, 255]
        );
        top.blend = BlendMode::Normal;
        assert_eq!(
            composite(1, 1, &[back.clone(), top.clone()]).unwrap(),
            top.pixels
        );
        assert_eq!(composite(1, 1, &[top, back.clone()]).unwrap(), back.pixels);
    }

    #[test]
    fn partial_alpha_and_visibility_are_applied_once() {
        let mut back = tile("back", [255, 0, 0, 255], BlendMode::Normal, 255);
        let mut top = tile("top", [0, 0, 255, 128], BlendMode::Normal, 128);
        assert_eq!(
            composite(1, 1, &[back.clone(), top.clone()]).unwrap(),
            [191, 0, 64, 255]
        );
        back.visible = false;
        top.blend = BlendMode::Multiply;
        assert_eq!(
            composite(1, 1, &[back, top.clone()]).unwrap(),
            [0, 0, 255, 64]
        );
        top.opacity = 0;
        assert_eq!(composite(1, 1, &[top]).unwrap(), [0, 0, 0, 0]);
        assert_eq!(composite(2, 1, &[]).unwrap(), [0; 8]);
    }

    #[test]
    fn integer_blending_matches_porter_duff_reference() {
        for mode in [BlendMode::Normal, BlendMode::Screen, BlendMode::Multiply] {
            for a in [0, 13, 63, 128, 254, 255] {
                for b in [0, 21, 100, 160, 255] {
                    for opacity in [0, 1, 95, 217, 255] {
                        let src = [221, 80, 107, a];
                        let before = [240, 33, 155, b];
                        let mut result = before;
                        blend_pixel(&mut result, &src, opacity, mode);
                        let sa = f64::from(a) * f64::from(opacity) / 65025.;
                        let ba = f64::from(b) / 255.;
                        let out_alpha = sa + ba * (1. - sa);
                        let alpha = (out_alpha * 255.).round() as u8;
                        assert_eq!(result[3], alpha);
                        if alpha == 0 {
                            continue;
                        }
                        for channel in 0..3 {
                            let s = f64::from(src[channel]) / 255.;
                            let b = f64::from(before[channel]) / 255.;
                            let f = match mode {
                                BlendMode::Normal => s,
                                BlendMode::Multiply => s * b,
                                BlendMode::Screen => s + b - s * b,
                            };
                            let value = (255.
                                * (b * ba * (1. - sa) + s * sa * (1. - ba) + f * sa * ba)
                                / out_alpha)
                                .round() as u8;
                            assert!(result[channel].abs_diff(value) <= 1);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn rejects_bad_geometry_labels_ids_and_total_layer_memory() {
        assert!(rgba_len(0, 3).is_err());
        assert!(rgba_len(u32::MAX, 2).is_err());
        assert!(rgba_len(4096, 4096).is_err());
        assert_eq!(rgba_len(1000, 300).unwrap(), 1_200_000);
        let same = tile("dupe", [1, 2, 3, 4], BlendMode::Normal, 255);
        assert!(validate_layers(1, 1, &[same.clone(), same.clone()]).is_err());
        assert!(validate_layers(1, 2, &[same.clone()]).is_err());
        assert!(validate_layers(4096, 2800, &[same.clone(), same.clone(), same.clone()]).is_err());
        assert!(validate_layers(1, 1, &vec![same; MAX_LAYERS + 1]).is_err());
        assert!(RasterLayer::empty("../bad".into(), "x".into(), 1, 1).is_err());
        assert!(RasterLayer::empty("good".into(), "bad\nname".into(), 1, 1).is_err());
        assert_eq!(
            RasterLayer::empty("ok".into(), "Кириллица".into(), 1, 1)
                .unwrap()
                .pixels,
            [0; 4]
        );
    }
}
