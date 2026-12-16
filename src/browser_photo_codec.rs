//! Decode only bounded local clipboard raster, and send a fresh JPEG to the
//! trusted note renderer. No clipboard URLs, HTML, paths, or metadata persist.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use image::{ImageFormat, ImageReader, Limits, RgbImage, codecs::jpeg::JpegEncoder, imageops};
use std::io::{Cursor, Write};

pub const MAX_PNG_BYTES: usize = 16 * 1024 * 1024;
const MAX_PIXELS: u32 = 12 * 1024 * 1024;
const MAX_SIDE: u32 = 8192;
pub const MAX_DIB_BYTES: usize = (MAX_PIXELS as usize) * 4 + 124;
const JPEG_URI: &str = "data:image/jpeg;base64,";
const MAX_URI: usize = 512 * 1024;
const MAX_JPEG: usize = (MAX_URI - JPEG_URI.len()) / 4 * 3;

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const BGRA_MASKS: [u32; 3] = [0x00ff_0000, 0x0000_ff00, 0x0000_00ff];
const ALPHA_MASK: u32 = 0xff00_0000;

fn checked_dimensions(width: u32, height: u32) -> Option<(u32, u32)> {
    let pixels = width.checked_mul(height)?;
    (width <= MAX_SIDE && height <= MAX_SIDE && (1..=MAX_PIXELS).contains(&pixels))
        .then_some((width, height))
}

fn png_dimensions(data: &[u8]) -> Option<(u32, u32)> {
    if data.len() > MAX_PNG_BYTES
        || !data.starts_with(PNG_MAGIC)
        || data.get(8..16)? != b"\0\0\0\rIHDR"
    {
        return None;
    }
    checked_dimensions(
        u32::from_be_bytes(data.get(16..20)?.try_into().ok()?),
        u32::from_be_bytes(data.get(20..24)?.try_into().ok()?),
    )
}

fn opaque(channel: u8, alpha: u8) -> u8 {
    let a = u32::from(alpha);
    ((u32::from(channel) * a + 255 * (255 - a) + 127) / 255) as u8
}

fn png(data: &[u8]) -> Option<RgbImage> {
    let (width, height) = png_dimensions(data)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(width);
    limits.max_image_height = Some(height);
    limits.max_alloc = Some(112 * 1024 * 1024);
    let mut reader = ImageReader::with_format(Cursor::new(data), ImageFormat::Png);
    reader.limits(limits);
    let pixels = reader.decode().ok()?.into_rgba8();
    Some(RgbImage::from_fn(width, height, |x, y| {
        let [r, g, b, a] = pixels.get_pixel(x, y).0;
        image::Rgb([opaque(r, a), opaque(g, a), opaque(b, a)])
    }))
}

fn le16(data: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        data.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

fn le32(data: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        data.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

struct Dib<'a> {
    pixels: &'a [u8],
    width: u32,
    height: u32,
    stride: usize,
    bytes_per_pixel: usize,
    top_down: bool,
    has_alpha: bool,
}

fn dib_layout(data: &[u8]) -> Option<Dib<'_>> {
    if data.len() > MAX_DIB_BYTES {
        return None;
    }
    // BITMAPINFOHEADER, BITMAPV4HEADER and BITMAPV5HEADER only. Palette
    // indices, compressed bitmaps, JPEG payloads, and profiles are not used.
    let header = usize::try_from(le32(data, 0)?).ok()?;
    if !matches!(header, 40 | 108 | 124) || data.get(..header).is_none() {
        return None;
    }
    let width = i32::from_le_bytes(data.get(4..8)?.try_into().ok()?);
    let height = i32::from_le_bytes(data.get(8..12)?.try_into().ok()?);
    let top_down = height < 0;
    let (width, height) = checked_dimensions(u32::try_from(width).ok()?, height.unsigned_abs())?;
    let bpp = le16(data, 14)?;
    if le16(data, 12)? != 1
        || !matches!(bpp, 24 | 32)
        || le32(data, 32)? != 0
        || (header == 124 && (le32(data, 112)? != 0 || le32(data, 116)? != 0))
    {
        return None;
    }
    let bits = le32(data, 16)?;
    let offset = match bits {
        0 => header, // BI_RGB: BGR or BGRA; the reserved byte is not used as alpha.
        3 if bpp == 32 => {
            // BI_BITFIELDS: accept only byte-aligned standard B/G/R masks.
            if [le32(data, 40)?, le32(data, 44)?, le32(data, 48)?] != BGRA_MASKS {
                return None;
            }
            if header == 40 { 52 } else { header }
        }
        _ => return None,
    };
    let alpha = if header > 40 { le32(data, 52)? } else { 0 };
    if !matches!(alpha, 0 | ALPHA_MASK) {
        return None;
    }
    let bytes_per_pixel = usize::from(bpp / 8);
    let row = (width as usize).checked_mul(bytes_per_pixel)?;
    let stride = row.checked_add(3)? & !3;
    let size = stride.checked_mul(height as usize)?;
    let pixels = data.get(offset..offset.checked_add(size)?)?;
    Some(Dib {
        pixels,
        width,
        height,
        stride,
        bytes_per_pixel,
        top_down,
        has_alpha: alpha == ALPHA_MASK && bpp == 32,
    })
}

fn dib(data: &[u8]) -> Option<RgbImage> {
    let bitmap = dib_layout(data)?;
    Some(RgbImage::from_fn(bitmap.width, bitmap.height, |x, y| {
        let y = if bitmap.top_down {
            y
        } else {
            bitmap.height - 1 - y
        };
        let start = y as usize * bitmap.stride + x as usize * bitmap.bytes_per_pixel;
        let p = &bitmap.pixels[start..start + bitmap.bytes_per_pixel];
        // Chromium/Win32 stores premultiplied BGRA when an alpha mask is
        // explicit. Composite it onto white for the JPEG note format.
        let clear = if bitmap.has_alpha { 255 - p[3] } else { 0 };
        image::Rgb([
            p[2].saturating_add(clear),
            p[1].saturating_add(clear),
            p[0].saturating_add(clear),
        ])
    }))
}

/// Cheap inspection while the native clipboard memory is locked. The image
/// decoder runs only on our copy, after all system handles have been released.
pub fn plausible(data: &[u8], is_png: bool) -> bool {
    if is_png {
        png_dimensions(data).is_some()
    } else {
        dib_layout(data).is_some()
    }
}

struct LimitedJpeg(Vec<u8>);

impl Write for LimitedJpeg {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        if data.len() > MAX_JPEG - self.0.len() {
            return Err(std::io::ErrorKind::FileTooLarge.into());
        }
        self.0.extend_from_slice(data);
        Ok(data.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn jpeg(mut rgb: RgbImage) -> Option<String> {
    for (long_edge, quality) in [(1400, 84), (1400, 72), (1120, 76), (880, 73), (640, 68)] {
        let big = rgb.width().max(rgb.height());
        if big > long_edge {
            let scaled = |n: u32| (n * long_edge / big).max(1);
            rgb = imageops::thumbnail(&rgb, scaled(rgb.width()), scaled(rgb.height()));
        }
        let mut bytes = LimitedJpeg(Vec::new());
        if JpegEncoder::new_with_quality(&mut bytes, quality)
            .encode_image(&rgb)
            .is_ok()
        {
            return Some(format!("{JPEG_URI}{}", STANDARD.encode(bytes.0)));
        }
    }
    None
}

pub fn clipboard_jpeg(data: &[u8], is_png: bool) -> Option<String> {
    jpeg(if is_png { png(data)? } else { dib(data)? })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ExtendedColorType, ImageEncoder};

    fn dib_fixture(header: usize, width: i32, height: i32, bpp: u16) -> Vec<u8> {
        let row = ((width as usize * (bpp as usize / 8)) + 3) & !3;
        let mut d = vec![0; header + row * height.unsigned_abs() as usize];
        d[..4].copy_from_slice(&(header as u32).to_le_bytes());
        d[4..8].copy_from_slice(&width.to_le_bytes());
        d[8..12].copy_from_slice(&height.to_le_bytes());
        d[12..14].copy_from_slice(&1u16.to_le_bytes());
        d[14..16].copy_from_slice(&bpp.to_le_bytes());
        d
    }

    #[test]
    fn native_png_is_decoded_and_reencoded_without_source_metadata() {
        let mut input = Vec::new();
        image::codecs::png::PngEncoder::new(&mut input)
            .write_image(
                &[243, 2, 1, 0, 0, 112, 220, 255],
                2,
                1,
                ExtendedColorType::Rgba8,
            )
            .unwrap();
        assert!(plausible(&input, true));
        assert_eq!(png(&input).unwrap().as_raw(), &[255, 255, 255, 0, 112, 220]);
        let uri = clipboard_jpeg(&input, true).unwrap();
        let jpg = STANDARD
            .decode(uri.strip_prefix(JPEG_URI).unwrap())
            .unwrap();
        assert_eq!(image::guess_format(&jpg).unwrap(), ImageFormat::Jpeg);
        assert_eq!(image::load_from_memory(&jpg).unwrap().width(), 2);
    }

    #[test]
    fn native_dib_24_bpp_padding_and_bottom_up_order_are_respected() {
        let mut d = dib_fixture(40, 1, 2, 24);
        // The first stored row is bottom blue; the top row is red.
        d[40..48].copy_from_slice(&[255, 0, 0, 0xba, 0, 0, 255, 0xad]);
        assert_eq!(dib(&d).unwrap().as_raw(), &[255, 0, 0, 0, 0, 255]);
        assert!(clipboard_jpeg(&d, false).unwrap().starts_with(JPEG_URI));
    }

    #[test]
    fn native_dibv5_supports_bgra_alpha_and_top_down_order() {
        let mut d = dib_fixture(124, 1, -2, 32);
        d[52..56].copy_from_slice(&ALPHA_MASK.to_le_bytes());
        d[124..132].copy_from_slice(&[0, 0, 127, 128, 255, 0, 0, 255]);
        for compression in [0u32, 3] {
            d[16..20].copy_from_slice(&compression.to_le_bytes());
            for (i, mask) in BGRA_MASKS.into_iter().enumerate() {
                d[40 + i * 4..44 + i * 4].copy_from_slice(&mask.to_le_bytes());
            }
            assert_eq!(dib(&d).unwrap().as_raw(), &[254, 127, 127, 0, 0, 255]);
        }
    }

    #[test]
    fn oversized_corrupt_and_non_raster_clipboard_payloads_are_never_imported() {
        for data in [
            b"<img src='https://invalid'>".as_slice(),
            b"https://invalid/",
            b"C:\\Users\\image.png",
        ] {
            for is_png in [false, true] {
                assert!(!plausible(data, is_png));
                assert!(clipboard_jpeg(data, is_png).is_none());
            }
        }
        let mut probe = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        probe.extend([255u8; 8]);
        assert!(png(&probe).is_none());
        let d = dib_fixture(124, 2, 2, 32);
        for len in 0..d.len() {
            assert!(dib(&d[..len]).is_none());
        }
        for (offset, bad) in [
            (4, i32::MAX as u32),
            (8, i32::MIN as u32),
            (16, 5),
            (32, 1),
            (112, 124),
        ] {
            let mut modified = d.clone();
            modified[offset..offset + 4].copy_from_slice(&bad.to_le_bytes());
            assert!(dib(&modified).is_none());
        }
    }

    #[test]
    fn noisy_large_photo_is_bounded_even_after_base64_encoding() {
        let mut seed = 0x1234_5678u32;
        let data = std::iter::repeat_with(|| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as u8
        })
        .take(1700 * 1300 * 3)
        .collect();
        let uri = jpeg(RgbImage::from_raw(1700, 1300, data).unwrap()).unwrap();
        assert!(uri.len() <= MAX_URI);
        let bytes = STANDARD
            .decode(uri.strip_prefix(JPEG_URI).unwrap())
            .unwrap();
        let img = image::load_from_memory(&bytes).unwrap();
        assert!(img.width().max(img.height()) <= 1400);
        assert!((img.width() as f64 / img.height() as f64 - 17.0 / 13.0).abs() < 0.02);
    }
}
