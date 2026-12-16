//! The trusted Windows workspace picks from the OS's installed family
//! names. No filesystem paths, font bytes, font installation or network.
use std::collections::BTreeMap;
use windows::Win32::{
    Foundation::{HWND, LPARAM},
    Graphics::Gdi::{
        DEFAULT_CHARSET, EnumFontFamiliesExW, GetDC, LOGFONTW, RASTER_FONTTYPE, ReleaseDC,
        SYMBOL_CHARSET, TEXTMETRICW,
    },
};

const MAX_FAMILIES: usize = 1024;
const MAX_ENTRIES: usize = 8192;
const MAX_UTF16: usize = 31;

fn name(value: &[u16]) -> Option<String> {
    // GDI may return vertical aliases ("@...") and localized names.
    // Whitelist human-readable name characters, not style syntax or paths.
    let end = value.iter().position(|&u| u == 0)?;
    if !(1..=MAX_UTF16).contains(&end) {
        return None;
    }
    let text = String::from_utf16(&value[..end]).ok()?;
    if text.trim() != text
        || !text.chars().any(char::is_alphanumeric)
        || !text.chars().all(|c| {
            c.is_alphanumeric() || matches!(c, ' ' | '.' | '_' | '(' | ')' | '\'' | '+' | '&' | '-')
        })
    {
        return None;
    }
    Some(text)
}

#[derive(Default)]
struct Families {
    count: usize,
    names: BTreeMap<String, String>,
}

impl Families {
    fn offer(&mut self, value: &[u16], raster: bool, symbol: bool) -> bool {
        self.count += 1;
        if !raster
            && !symbol
            && let Some(value) = name(value)
        {
            self.names.entry(value.to_lowercase()).or_insert(value);
        }
        self.count < MAX_ENTRIES && self.names.len() < MAX_FAMILIES
    }
}

unsafe extern "system" fn collect(
    font: *const LOGFONTW,
    _: *const TEXTMETRICW,
    kind: u32,
    context: LPARAM,
) -> i32 {
    if !font.is_null() && context.0 != 0 {
        // GDI passes borrowed data and calls back synchronously before
        // list() returns; the context points at that call's unique collector.
        let current = unsafe { &*font };
        let families = unsafe { &mut *(context.0 as *mut Families) };
        return i32::from(families.offer(
            &current.lfFaceName,
            kind & RASTER_FONTTYPE != 0,
            current.lfCharSet == SYMBOL_CHARSET,
        ));
    }
    0
}

pub fn list(hwnd: HWND) -> Vec<String> {
    let mut families = Families::default();
    unsafe {
        let dc = GetDC(Some(hwnd));
        if dc.is_invalid() {
            return Vec::new();
        }
        let query = LOGFONTW {
            lfCharSet: DEFAULT_CHARSET,
            ..Default::default()
        };
        EnumFontFamiliesExW(
            dc,
            &query,
            Some(collect),
            LPARAM((&mut families as *mut Families) as isize),
            0,
        );
        ReleaseDC(Some(hwnd), dc);
    }
    families.names.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    #[test]
    fn installed_family_filters_assets_css_and_vertical_aliases() {
        for input in ["Segoe UI", "MS (Marks) & Co.", "Дежавю Плюс", "游明朝"] {
            assert_eq!(name(&wide(input)).as_deref(), Some(input));
        }
        for input in [
            "",
            " Arial ",
            "@Vertical",
            "C:\\Fonts\\Foo.ttf",
            "https://invalid",
            "x\"; width:0;",
            "x, sans-serif",
            "\nFake",
            "\u{202e}Family",
            "A\u{200d}",
            "a!x",
            "01234567890123456789012345678901",
        ] {
            assert!(name(&wide(input)).is_none(), "{input}");
        }
        assert!(name(&[0xdead, 0]).is_none());
        assert!(name(&[b'a' as u16]).is_none());
    }

    #[test]
    fn installed_outline_families_are_deduplicated_and_bounded() {
        let mut families = Families::default();
        assert!(families.offer(&wide("Tahoma"), false, false));
        assert!(families.offer(&wide("tahoma"), false, false));
        assert!(families.offer(&wide("Arial"), false, false));
        assert!(families.offer(&wide("Wingdings"), false, true));
        assert!(families.offer(&wide("System"), true, false));
        assert_eq!(
            families.names.into_values().collect::<Vec<_>>(),
            ["Arial", "Tahoma"]
        );
        let mut families = Families::default();
        for n in 0..MAX_FAMILIES {
            assert_eq!(
                families.offer(&wide(&format!("Installed {n}")), false, false),
                n + 1 < MAX_FAMILIES
            );
        }
        assert_eq!(families.names.len(), MAX_FAMILIES);
    }
}
