//! All privileged browser controls are native child controls. Draw their
//! icons as vectors instead of relying on an emoji or web font. No website
//! can draw over these controls or read the edit control's contents.
use super::{
    BACK, CLOSE, FORWARD, GO, Palette, Phase, RELOAD, SPLIT, Slot, Toolbar, pane::mix, px,
};
use windows::Win32::{
    Foundation::{COLORREF, HWND, LPARAM, RECT, WPARAM},
    Graphics::Gdi::*,
    UI::{
        Controls::{DRAWITEMSTRUCT, ODS_DISABLED, ODS_FOCUS, ODS_HOTLIGHT, ODS_SELECTED},
        HiDpi::GetDpiForWindow,
        WindowsAndMessaging::{GetClientRect, SendMessageW, WM_SETFONT},
    },
};
use windows::core::w;

const fn rgb(n: u32) -> COLORREF {
    COLORREF((n & 0x00ff00) | ((n >> 16) & 0xff) | ((n & 0xff) << 16))
}

#[derive(Default)]
pub(super) struct Fonts {
    pub dpi: i32,
    normal: HFONT,
    small: HFONT,
    heading: HFONT,
}

impl Fonts {
    pub fn new(dpi: i32, controls: &[HWND], status: HWND) -> Self {
        unsafe {
            let make = |height, weight: FONT_WEIGHT| {
                CreateFontW(
                    -px(height, dpi),
                    0,
                    0,
                    0,
                    weight.0 as i32,
                    0,
                    0,
                    0,
                    DEFAULT_CHARSET,
                    OUT_DEFAULT_PRECIS,
                    CLIP_DEFAULT_PRECIS,
                    CLEARTYPE_QUALITY,
                    DEFAULT_PITCH.0 as u32,
                    w!("Segoe UI"),
                )
            };
            let font = Self {
                dpi,
                normal: make(15, FW_NORMAL),
                small: make(13, FW_NORMAL),
                heading: make(24, FW_SEMIBOLD),
            };
            for &hwnd in controls {
                SendMessageW(
                    hwnd,
                    WM_SETFONT,
                    Some(WPARAM(font.normal.0 as usize)),
                    Some(LPARAM(0)),
                );
            }
            SendMessageW(
                status,
                WM_SETFONT,
                Some(WPARAM(font.small.0 as usize)),
                Some(LPARAM(0)),
            );
            font
        }
    }
}

impl Drop for Fonts {
    fn drop(&mut self) {
        unsafe {
            for font in [self.normal, self.small, self.heading] {
                if !font.is_invalid() {
                    let _ = DeleteObject(font.into());
                }
            }
        }
    }
}

pub(super) fn control_color(dc: HDC, edit: bool, theme: Palette) -> HBRUSH {
    unsafe {
        let color = rgb(if edit { theme.field } else { theme.base });
        SetTextColor(dc, rgb(if edit { theme.field_text } else { theme.muted }));
        SetBkColor(dc, color);
        SetDCBrushColor(dc, color);
        HBRUSH(GetStockObject(DC_BRUSH).0)
    }
}

fn fill(dc: HDC, rect: RECT, color: COLORREF) {
    unsafe {
        SetDCBrushColor(dc, color);
        FillRect(dc, &rect, HBRUSH(GetStockObject(DC_BRUSH).0));
    }
}

fn round(dc: HDC, r: RECT, fill: COLORREF, border: COLORREF, radius: i32) {
    unsafe {
        SelectObject(dc, GetStockObject(DC_BRUSH));
        SelectObject(dc, GetStockObject(DC_PEN));
        SetDCPenColor(dc, border);
        SetDCBrushColor(dc, fill);
        let _ = RoundRect(dc, r.left, r.top, r.right, r.bottom, radius, radius);
    }
}

fn label(dc: HDC, font: HFONT, color: COLORREF, mut r: RECT, text: &str) {
    unsafe {
        SelectObject(dc, font.into());
        SetTextColor(dc, color);
        SetBkMode(dc, TRANSPARENT);
        let mut wide: Vec<u16> = text.encode_utf16().collect();
        DrawTextW(
            dc,
            &mut wide,
            &mut r,
            DT_SINGLELINE | DT_VCENTER | DT_CENTER | DT_END_ELLIPSIS | DT_NOPREFIX,
        );
    }
}

fn rect(slot: Slot) -> RECT {
    RECT {
        left: slot.x,
        top: slot.y,
        right: slot.x + slot.w,
        bottom: slot.y + slot.h,
    }
}

pub(super) fn paint(
    hwnd: HWND,
    fonts: &Fonts,
    toolbar: Toolbar,
    phase: Phase,
    landing: bool,
    address_focus: bool,
    theme: Palette,
) {
    unsafe {
        let mut ps = PAINTSTRUCT::default();
        let dc = BeginPaint(hwnd, &mut ps);
        let saved = SaveDC(dc);
        let mut bounds = RECT::default();
        let _ = GetClientRect(hwnd, &mut bounds);
        let p = |d| px(d, fonts.dpi);
        fill(dc, bounds, rgb(theme.base));
        fill(dc, RECT { right: 1, ..bounds }, rgb(theme.border));
        fill(
            dc,
            RECT {
                top: toolbar.bottom - 1,
                bottom: toolbar.bottom,
                ..bounds
            },
            rgb(theme.border),
        );
        round(
            dc,
            rect(toolbar.address),
            rgb(theme.field),
            if address_focus {
                rgb(theme.focus)
            } else {
                rgb(theme.border)
            },
            p(15),
        );
        if landing && bounds.bottom >= toolbar.bottom + p(170) {
            let center_y = (bounds.bottom + toolbar.bottom) / 2;
            let center_x = bounds.right / 2;
            let row = |top, h| RECT {
                left: p(14),
                right: bounds.right - p(14),
                top: center_y + p(top),
                bottom: center_y + p(top + h),
            };
            let (title, first, hint) = match phase {
                Phase::Starting => (
                    "Браузер FNS",
                    "Открываем приватную вкладку…",
                    "Уже можно вводить адрес или запрос.",
                ),
                Phase::Ready => (
                    "Браузер FNS",
                    "Введи адрес или запрос и нажми Enter.",
                    "Ctrl+L — адрес    F6 — фокус    Ctrl+W — к доскам",
                ),
                Phase::Failed => (
                    "Вкладка недоступна",
                    "Закрой вкладку и открой её снова.",
                    "Если не помогло, обнови Microsoft Edge WebView2.",
                ),
            };
            // A private start page with no website, remote requests or scripts.
            let globe = RECT {
                left: center_x - p(20),
                right: center_x + p(20),
                ..row(-73, 40)
            };
            let _ = SelectObject(dc, GetStockObject(HOLLOW_BRUSH));
            let _ = SelectObject(dc, GetStockObject(DC_PEN));
            SetDCPenColor(dc, rgb(theme.focus));
            let _ = Ellipse(dc, globe.left, globe.top, globe.right, globe.bottom);
            let _ = Ellipse(
                dc,
                center_x - p(9),
                globe.top,
                center_x + p(9),
                globe.bottom,
            );
            let _ = MoveToEx(dc, globe.left, center_y - p(53), None);
            let _ = LineTo(dc, globe.right, center_y - p(53));
            label(dc, fonts.heading, rgb(theme.text), row(-23, 34), title);
            label(dc, fonts.normal, rgb(theme.muted), row(16, 25), first);
            label(dc, fonts.small, rgb(theme.muted), row(47, 22), hint);
        }
        let _ = RestoreDC(dc, saved);
        let _ = EndPaint(hwnd, &ps);
    }
}

pub(super) fn draw_button(item: &DRAWITEMSTRUCT, fonts: &Fonts, split: bool, theme: Palette) {
    unsafe {
        let dc = item.hDC;
        let saved = SaveDC(dc);
        let r = item.rcItem;
        let p = |dip| px(dip, GetDpiForWindow(item.hwndItem).max(96) as i32);
        let id = item.CtlID as u16;
        let enabled = item.itemState.0 & ODS_DISABLED.0 == 0;
        let hot = item.itemState.0 & (ODS_HOTLIGHT.0 | ODS_SELECTED.0) != 0;
        let focus = item.itemState.0 & ODS_FOCUS.0 != 0;
        let primary = id == GO && enabled;
        let base = if primary { theme.accent } else { theme.field };
        let foreground = if primary {
            theme.accent_text
        } else {
            theme.field_text
        };
        let bg = if hot && enabled {
            mix(base, foreground, 10)
        } else {
            base
        };
        let fg = rgb(if enabled {
            foreground
        } else {
            mix(base, foreground, 35)
        });
        fill(dc, r, rgb(theme.base));
        round(
            dc,
            r,
            rgb(bg),
            rgb(if focus { foreground } else { bg }),
            p(15),
        );
        if id == CLOSE {
            label(dc, fonts.normal, fg, r, "В FNS");
        } else {
            let x = (r.right + r.left) / 2;
            let y = (r.bottom + r.top) / 2;
            let pen = CreatePen(PS_SOLID, p(2), fg);
            SelectObject(dc, pen.into());
            SelectObject(dc, GetStockObject(HOLLOW_BRUSH));
            let line = |x1, y1, x2, y2| {
                let _ = MoveToEx(dc, x + p(x1), y + p(y1), None);
                let _ = LineTo(dc, x + p(x2), y + p(y2));
            };
            match id {
                BACK | FORWARD => {
                    let sign = if id == BACK { -1 } else { 1 };
                    line(-7 * sign, 0, 7 * sign, 0);
                    line(sign, -6, 7 * sign, 0);
                    line(7 * sign, 0, sign, 6);
                }
                RELOAD => {
                    let _ = Arc(
                        dc,
                        x - p(7),
                        y - p(7),
                        x + p(7),
                        y + p(7),
                        x + p(6),
                        y - p(3),
                        x + p(8),
                        y + p(2),
                    );
                    line(6, -8, 6, -3);
                    line(6, -3, 1, -3);
                }
                GO => {
                    let _ = Ellipse(dc, x - p(7), y - p(7), x + p(4), y + p(4));
                    line(3, 3, 8, 8);
                }
                SPLIT => {
                    let _ = RoundRect(dc, x - p(8), y - p(7), x + p(9), y + p(8), p(4), p(4));
                    if split {
                        line(3, -2, -3, -2);
                        line(-3, -2, -3, 4);
                        line(-3, -2, 3, 4);
                    } else {
                        line(-1, -6, -1, 7);
                    }
                }
                _ => {}
            }
            let _ = RestoreDC(dc, saved);
            let _ = DeleteObject(pen.into());
            return;
        }
        let _ = RestoreDC(dc, saved);
    }
}
