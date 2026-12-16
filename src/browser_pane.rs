//! Layout and initialization of the Windows browser. No Win32 calls here:
//! exercise the same logic on non-Windows builders and at fractional DPI.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub(super) enum Phase {
    #[default]
    Starting,
    Ready,
    Failed,
}

/// The start page is native. A submitted (not merely typed) address may
/// wait for the renderer, but cannot leave the app before the last guard.
#[derive(Debug, Default)]
pub(super) struct LaunchGate {
    phase: Phase,
    pending: Option<String>,
}

impl LaunchGate {
    pub fn phase(&self) -> Phase {
        self.phase
    }
    pub fn submit(&mut self, address: String) -> Option<String> {
        match self.phase {
            Phase::Starting => {
                self.pending = Some(address);
                None
            }
            Phase::Ready => Some(address),
            Phase::Failed => None,
        }
    }
    pub fn cancel(&mut self) {
        self.pending = None;
    }
    pub fn ready(&mut self) -> Option<String> {
        if self.phase != Phase::Starting {
            return None;
        }
        self.phase = Phase::Ready;
        self.pending.take()
    }
    pub fn fail(&mut self) {
        self.cancel();
        self.phase = Phase::Failed;
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) struct Palette {
    pub base: u32,
    pub field: u32,
    pub border: u32,
    pub text: u32,
    pub muted: u32,
    pub field_text: u32,
    pub accent: u32,
    pub accent_text: u32,
    pub focus: u32,
}

impl Default for Palette {
    fn default() -> Self {
        Self {
            base: 0x16181e,
            field: 0x232732,
            border: 0x373d4a,
            text: 0xf5f6f9,
            muted: 0xadb6ca,
            field_text: 0xf5f6f9,
            accent: 0xffd27e,
            accent_text: 0x16181e,
            focus: 0xffd27e,
        }
    }
}

fn color(value: &str) -> Option<u32> {
    let code = value.strip_prefix('#')?;
    if code.len() != 6 || !code.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    u32::from_str_radix(code, 16).ok()
}

fn luminance(rgb: u32) -> f64 {
    let component = |shift| {
        let c = ((rgb >> shift) & 255u32) as f64 / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * component(16) + 0.7152 * component(8) + 0.0722 * component(0)
}

fn contrast(a: u32, b: u32) -> f64 {
    let (a, b) = (luminance(a), luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

fn ink(bg: u32) -> u32 {
    if contrast(bg, 0xffffff) >= contrast(bg, 0) {
        0xffffff
    } else {
        0
    }
}

pub(super) fn mix(a: u32, b: u32, percent: u32) -> u32 {
    let channel =
        |i| (((a >> i) & 255u32) * (100 - percent) + ((b >> i) & 255u32) * percent) / 100u32;
    (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

impl Palette {
    /// Only three exact opaque colours from the local workspace are accepted.
    /// No CSS, URLs, custom fonts, note contents or settings reach a website.
    pub fn parse([base, field, accent]: [&str; 3]) -> Option<Self> {
        let (base, field, accent) = (color(base)?, color(field)?, color(accent)?);
        let text = ink(base);
        let muted = mix(base, text, 72);
        let field_text = ink(field);
        let focus = if contrast(accent, base) >= 3.0 && contrast(accent, field) >= 3.0 {
            accent
        } else {
            field_text
        };
        Some(Self {
            base,
            field,
            accent,
            text,
            field_text,
            focus,
            border: mix(field, field_text, 22),
            muted: if contrast(base, muted) >= 4.5 {
                muted
            } else {
                text
            },
            accent_text: ink(accent),
        })
    }
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Pane {
    pub board_width: i32,
    pub can_split: bool,
}

impl Pane {
    pub fn new(width: i32, dpi: i32, preference: Option<bool>) -> Self {
        let can_split = width >= px(1_060, dpi);
        let split = can_split && preference.unwrap_or(width >= px(1_260, dpi));
        Self {
            board_width: if split {
                (i64::from(width) * 53 / 100) as i32
            } else {
                0
            },
            can_split,
        }
    }

    /// A full-width web page may still have the split control. If resizing
    /// hides that control, move focus even if the board was already hidden.
    pub fn hides_focus(&self, was_split: bool, on_board: bool, on_split_toggle: bool) -> bool {
        (was_split && self.board_width == 0 && on_board) || (!self.can_split && on_split_toggle)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Zone {
    Board,
    Toolbar,
    Page,
}

/// F6/Shift+F6 traverse visible surfaces only. A failed or still-loading
/// browser still has the native Close button and can never trap focus.
pub(super) fn next_zone(from: Zone, split: bool, page: bool, reverse: bool) -> Zone {
    use Zone::*;
    match (from, reverse) {
        (Board, true) if page => Page,
        (Board, _) => Toolbar,
        (Toolbar, true) if split => Board,
        (Toolbar, _) if page => Page,
        (Toolbar, _) if split => Board,
        (Page, false) if split => Board,
        _ => Toolbar,
    }
}

pub(super) fn px(dip: i32, dpi: i32) -> i32 {
    (dip * dpi.max(96) + 48 * dip.signum()) / 96
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Slot {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Toolbar {
    pub back: Slot,
    pub forward: Slot,
    pub reload: Slot,
    pub address: Slot,
    pub go: Slot,
    pub split: Option<Slot>,
    pub close: Slot,
    pub status: Slot,
    pub bottom: i32,
}

impl Toolbar {
    pub fn new(width: i32, dpi: i32, can_split: bool) -> Self {
        let p = |dip| px(dip, dpi);
        let pad = p(10);
        let gap = p(5);
        let size = p(34);
        let compact = width < p(470);
        // The entire display can be narrower than the normal minimum at
        // very high scaling. Keep the Close button off the navigation row.
        let cramped = width < p(228);
        let button = |x| Slot {
            x,
            y: pad,
            w: size,
            h: size,
        };
        let back = button(pad);
        let forward = button(back.x + size + gap);
        let reload = button(forward.x + size + gap);
        let close = Slot {
            x: width - pad - p(87),
            y: if cramped { pad + 2 * (size + gap) } else { pad },
            w: p(87),
            ..back
        };
        let split = can_split.then_some(button(close.x - gap - size));
        let next = split.unwrap_or(close);
        let go = if compact {
            Slot {
                x: width - pad - size,
                y: pad + size + gap,
                ..back
            }
        } else {
            button(next.x - size - gap)
        };
        let x = if compact { pad } else { reload.x + size + gap };
        let address = Slot {
            x,
            y: go.y,
            w: (go.x - gap - x).max(1),
            h: size,
        };
        let status = Slot {
            x: pad,
            y: go.y + size + gap + if cramped { (size - p(20)) / 2 } else { 0 },
            w: if cramped {
                close.x - gap - pad
            } else {
                width - 2 * pad
            }
            .max(1),
            h: p(20),
        };
        let bottom = (status.y + status.h).max(close.y + close.h) + gap;
        Self {
            back,
            forward,
            reload,
            address,
            go,
            split,
            close,
            status,
            bottom,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn layout_fits_under_fractional_scaling_and_the_workspace_is_never_covered() {
        for dpi in [96, 110, 120, 144, 168, 180, 192, 216, 240, 288, 384] {
            for width in (px(150, dpi)..=px(2400, dpi)).step_by(7) {
                for pref in [None, Some(true), Some(false)] {
                    let pane = Pane::new(width, dpi, pref);
                    let w = width - pane.board_width;
                    if pane.board_width > 0 {
                        assert!(pane.can_split);
                        assert!(pane.board_width >= px(560, dpi));
                        assert!(w >= px(495, dpi));
                    }
                    let bar = Toolbar::new(w, dpi, pane.can_split);
                    assert!(
                        bar.address.w >= px(if w < px(210, dpi) { 89 } else { 145 }, dpi),
                        "{width} {dpi} {pref:?}: {bar:?}"
                    );
                    let mut all = vec![
                        bar.back,
                        bar.forward,
                        bar.reload,
                        bar.address,
                        bar.go,
                        bar.close,
                        bar.status,
                    ];
                    all.extend(bar.split);
                    for (i, a) in all.iter().enumerate() {
                        assert!(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h < bar.bottom);
                        for b in &all[i + 1..] {
                            assert!(
                                a.x + a.w <= b.x
                                    || b.x + b.w <= a.x
                                    || a.y + a.h <= b.y
                                    || b.y + b.h <= a.y,
                                "{width} {dpi} {pref:?}: {a:?} {b:?}"
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn a_temporary_narrow_window_does_not_destroy_the_split_preference() {
        assert_eq!(Pane::new(970, 96, Some(true)).board_width, 0);
        assert!(Pane::new(1170, 96, Some(true)).board_width > 0);
        assert_eq!(Pane::new(1170, 96, None).board_width, 0);
        assert!(Pane::new(1440, 96, None).board_width > 0);
        assert_eq!(Pane::new(1440, 96, Some(false)).board_width, 0);
    }

    #[test]
    fn resizing_a_full_width_browser_recovers_a_hidden_toggle() {
        let full = Pane::new(1200, 96, Some(false));
        let small = Pane::new(940, 96, Some(false));
        assert!(!full.hides_focus(false, false, true));
        assert!(small.hides_focus(false, false, true));
        assert!(small.hides_focus(true, true, false));
        assert!(!small.hides_focus(true, false, false));
        assert!(!Pane::new(1400, 96, None).hides_focus(true, true, false));
    }

    #[test]
    fn cycling_forward_and_backward_visits_every_visible_surface_once() {
        use Zone::*;
        for split in [false, true] {
            for page in [false, true] {
                let mut visible = vec![Toolbar];
                if page {
                    visible.push(Page);
                }
                if split {
                    visible.push(Board);
                }
                for (i, &from) in visible.iter().enumerate() {
                    let next = next_zone(from, split, page, false);
                    assert_eq!(next, visible[(i + 1) % visible.len()]);
                    assert_eq!(next_zone(next, split, page, true), from);
                }
            }
        }
    }
    #[test]
    fn submitted_navigation_waits_for_security_and_is_never_replayed_after_failure() {
        let mut gate = LaunchGate::default();
        assert_eq!(gate.phase(), Phase::Starting);
        assert!(gate.submit("first".into()).is_none());
        assert!(gate.submit("second".into()).is_none());
        assert_eq!(gate.ready().as_deref(), Some("second"));
        assert!(gate.ready().is_none());
        assert_eq!(gate.submit("third".into()).as_deref(), Some("third"));
        gate.fail();
        assert!(gate.submit("later".into()).is_none());
        assert!(gate.ready().is_none());
        assert_eq!(gate.phase(), Phase::Failed);
        let mut canceled = LaunchGate::default();
        assert!(canceled.submit("never".into()).is_none());
        canceled.cancel();
        assert!(canceled.ready().is_none());
        let mut failed = LaunchGate::default();
        assert!(failed.submit("never".into()).is_none());
        failed.fail();
        assert!(failed.ready().is_none());
        assert_eq!(failed.phase(), Phase::Failed);
    }

    #[test]
    fn custom_browser_chrome_accepts_only_hex_and_preserves_readable_ink() {
        for invalid in [
            "",
            "112233",
            "#-0f030",
            "#abcdef01",
            "#ff00g0",
            "#300",
            "url(x)",
            "#привет",
        ] {
            assert!(Palette::parse(["#010203", invalid, "#ffffff"]).is_none());
        }
        for bg in [
            "#000000", "#121212", "#32375A", "#777777", "#898989", "#EFEDED", "#ffea56", "#FFFFFF",
        ] {
            for accent in ["#000000", "#FFFFFF", "#777777", "#ff0044"] {
                let t = Palette::parse([bg, bg, accent]).unwrap();
                assert!(contrast(t.base, t.text) >= 4.5);
                assert!(contrast(t.base, t.muted) >= 4.5);
                assert!(contrast(t.accent, t.accent_text) >= 4.5);
                assert!(contrast(t.field, t.field_text) >= 4.5);
            }
        }
        assert_eq!(px(-8, 144), -px(8, 144));
    }
}
