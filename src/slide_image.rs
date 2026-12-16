//! Bounded offline slide photo interchange. Match the renderer's sanitizer.
//! Inspect the JPEG container without decoding pixels on each workspace save.
use base64::{Engine, engine::general_purpose::STANDARD};

const PREFIX: &str = "data:image/jpeg;base64,";
pub(super) const MAX_IMAGE_URI: usize = 200_000;
const MAX_DIMENSION: u32 = 960;

pub(super) fn jpeg_dimensions(uri: &str) -> Option<(u32, u32)> {
    if uri.len() > MAX_IMAGE_URI {
        return None;
    }
    let bytes = STANDARD.decode(uri.strip_prefix(PREFIX)?).ok()?;
    if !bytes.starts_with(&[0xff, 0xd8]) || !bytes.ends_with(&[0xff, 0xd9]) {
        return None;
    }
    let word = |at: usize| Some(u16::from_be_bytes([*bytes.get(at)?, *bytes.get(at + 1)?]));
    let mut at = 2;
    let mut frame = None;
    let mut scans = 0;
    let mut entropy = false;
    let mut scan_data = false;
    while at < bytes.len() {
        if entropy {
            let skip = bytes[at..].iter().position(|&b| b == 0xff)?;
            scan_data |= skip > 0;
            at += skip;
        }
        if bytes[at] != 0xff {
            return None;
        }
        while bytes.get(at) == Some(&0xff) {
            at += 1;
        }
        let marker = *bytes.get(at)?;
        at += 1;
        if entropy {
            if matches!(marker, 0x00 | 0xd0..=0xd7) {
                scan_data |= marker == 0;
                continue;
            }
            if !scan_data {
                return None;
            }
            entropy = false;
        }
        if marker == 0xd9 {
            let (width, height, _) = frame?;
            return (scans > 0 && at == bytes.len()).then_some((width, height));
        }
        let len = word(at)? as usize;
        let end = at + len;
        if len < 2 || end > bytes.len() {
            return None;
        }
        match marker {
            // Only 8-bit, one-frame baseline/progressive grayscale/RGB.
            0xc0..=0xc2 if frame.is_none() && len >= 11 && bytes[at + 2] == 8 => {
                let height = u32::from(word(at + 3)?);
                let width = u32::from(word(at + 5)?);
                let channels = bytes[at + 7] as usize;
                if !(1..=MAX_DIMENSION).contains(&width)
                    || !(1..=MAX_DIMENSION).contains(&height)
                    || !matches!(channels, 1 | 3)
                    || len != 8 + 3 * channels
                {
                    return None;
                }
                frame = Some((width, height, channels));
            }
            0xda if len >= 8 && scans < 64 => {
                let (_, _, channels) = frame?;
                let selected = bytes[at + 2] as usize;
                if !(1..=channels).contains(&selected) || len != 6 + 2 * selected {
                    return None;
                }
                scans += 1;
                entropy = true;
                scan_data = false;
            }
            0xc4 | 0xdb | 0xdd | 0xe0..=0xef | 0xfe => {}
            _ => return None,
        }
        at = end;
    }
    None
}
