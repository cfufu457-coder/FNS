//! A private, fixed-width RGB protocol for the native GTK toolbar. Neither
//! theme names, CSS, arbitrary settings nor URLs may enter the browser child.
use std::ffi::{CString, OsString};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Palette([u32; 3]);

impl Default for Palette {
    fn default() -> Self {
        // Keep the familiar purple Linux toolbar when there is no design.
        Self([0x291a42, 0x3a2854, 0xb69ce6])
    }
}

fn ink(color: u32) -> u32 {
    let c = |shift| {
        let v = ((color >> shift) & 255u32) as f64 / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    // Choose the higher contrast of pure black and white.
    let luminance = 0.2126 * c(16) + 0.7152 * c(8) + 0.0722 * c(0);
    if (luminance + 0.05).powi(2) >= 0.0525 {
        0
    } else {
        0xffffff
    }
}

impl Palette {
    pub(crate) fn parse(text: &[u8]) -> Option<Self> {
        if text.len() != 21 {
            return None;
        }
        let mut colors = [0; 3];
        for (rgb, part) in colors.iter_mut().zip(text.chunks_exact(7)) {
            if part[0] != b'#' || !part[1..].iter().all(u8::is_ascii_hexdigit) {
                return None;
            }
            *rgb = u32::from_str_radix(std::str::from_utf8(&part[1..]).ok()?, 16).ok()?;
        }
        Some(Self(colors))
    }

    pub(crate) fn argument(self) -> CString {
        let [base, field, accent] = self.0;
        CString::new(format!("--palette=#{base:06x}#{field:06x}#{accent:06x}"))
            .expect("RGB hexadecimal is ASCII")
    }

    pub(crate) fn from_args(mut args: impl Iterator<Item = OsString>) -> Result<Self, String> {
        match (args.next(), args.next()) {
            (None, None) => Some(Self::default()),
            (Some(arg), None) => arg
                .as_encoded_bytes()
                .strip_prefix(b"--palette=")
                .and_then(Self::parse),
            _ => None,
        }
        .ok_or_else(|| "Браузер FNS не принимает адреса через командную строку.".into())
    }

    pub(crate) fn css(self) -> CString {
        let [base, field, accent] = self.0;
        let (text, input, active) = (ink(base), ink(field), ink(accent));
        CString::new(format!("
  #fns-browser-toolbar {{ background: #{base:06x}; padding: 8px; }}
  #fns-browser-toolbar button, #fns-browser-toolbar entry {{
    color: #{input:06x}; background: #{field:06x}; border: 1px solid #{accent:06x}; border-radius: 7px;
    text-shadow: none; box-shadow: none; margin: 0;
  }}
  #fns-browser-toolbar button:disabled {{ opacity: 0.62; }}
  #fns-browser-toolbar button:focus, #fns-browser-toolbar entry:focus {{
    box-shadow: inset 0 0 0 2px #{input:06x};
  }}
  #fns-browser-toolbar button:hover, #fns-browser-toolbar entry selection {{
    color: #{active:06x}; background: #{accent:06x};
  }}
  #fns-browser-toolbar button:hover:focus {{ box-shadow: inset 0 0 0 2px #{active:06x}; }}
  #fns-browser-toolbar entry {{ padding: 5px 8px; caret-color: #{input:06x}; }}
  #fns-browser-status {{ background: #{base:06x}; color: #{text:06x}; padding: 6px 9px; }}
"))
            .expect("CSS contains only static rules and hexadecimal RGB")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_single_fixed_rgb_argument_can_cross_the_browser_boundary() {
        assert_eq!(
            Palette::from_args(std::iter::empty()).unwrap(),
            Palette::default()
        );
        for colors in ["#010203#FAF8ff#bB0040", "#ffffFF#000000#777777"] {
            let p = Palette::parse(colors.as_bytes()).unwrap();
            let arg = OsString::from(p.argument().to_str().unwrap());
            assert_eq!(Palette::from_args([arg.clone()].into_iter()).unwrap(), p);
            assert!(Palette::from_args([arg, "--extra".into()].into_iter()).is_err());
        }
        for invalid in [
            "",
            "#abc",
            "#112233#445566#12345g",
            " #112233#445566#778899",
            "#112233#445566#778899\n",
            "#112233#445566#abcde;",
            "#112233#445566#синий",
            "https://example.org",
            "url(file:///a)",
            "#111111#222222#333333#444444",
        ] {
            assert!(Palette::parse(invalid.as_bytes()).is_none());
            let arg = OsString::from(format!("--palette={invalid}"));
            assert!(Palette::from_args([arg].into_iter()).is_err());
        }
        assert_eq!(ink(0xffffff), 0);
        assert_eq!(ink(0x000000), 0xffffff);
        assert_eq!(ink(0x777777), 0);
        assert_eq!(ink(0x767676), 0);
        assert_eq!(ink(0x757575), 0xffffff);
    }
}
