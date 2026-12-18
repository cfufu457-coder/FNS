//! Shared native window policy. Keep time/DPI calculations pure so they can be
//! checked on either builder without a WebView or a running window manager.
use serde_json::{Value, json};
use std::time::{Duration, Instant};

// The streamlined desktop edition uses a fully opaque board surface. Do not
// reapply DWM/GTK alpha from historical workspace preferences or callbacks.
pub(crate) const OPAQUE_BOARD_SURFACE: bool = true;

/// A clear web surface and an actual desktop blur are different capabilities.
/// Keep legacy GTK / WebView2 alpha replies unchanged: they don't imply
/// that the operating system can blur the other windows behind this one.
pub(crate) fn glass_status(enabled: bool, supported: bool) -> Value {
    json!({"supported":supported, "enabled":enabled && supported, "blur":false})
}

/// A desktop request never silently degrades to an unblurred alpha surface.
/// This acknowledges the material selected by DWM, not a pixel measurement.
pub(crate) fn desktop_status(applied: bool) -> Value {
    json!({"supported":applied, "enabled":applied, "blur":applied, "desktop":applied})
}

/// DWM honours alpha for the whole top-level HWND, including native GDI
/// children that do not preserve it. Never apply glass or an inactive-window
/// fade to the browser. The theme request itself survives opening a pane.
#[cfg(any(windows, test))]
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct WindowsSurface {
    pub glass: bool,
    pub desktop: bool,
    pub opacity: f64,
}

#[cfg(any(windows, test))]
impl WindowsSurface {
    pub const OPAQUE: Self = Self {
        glass: false,
        desktop: false,
        opacity: 1.0,
    };

    pub fn plan(
        glass: bool,
        desktop: bool,
        opacity: f64,
        browser_open: bool,
        can_compose: bool,
    ) -> Self {
        if browser_open || !can_compose || (desktop && !glass) {
            Self::OPAQUE
        } else if glass {
            Self {
                glass: true,
                desktop,
                ..Self::OPAQUE
            }
        } else {
            Self {
                opacity,
                ..Self::OPAQUE
            }
        }
    }
}

/// Fit both the initial frame and its minimum size inside this monitor's
/// available workspace, even at 150–300% zoom or with a side taskbar.
pub(crate) fn fit(desired: i32, available: i32, dpi: i32) -> i32 {
    let scaled = (i64::from(desired) * i64::from(dpi.max(96)) + 48) / 96;
    scaled.clamp(1, i64::from(available.max(1))) as i32
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Close {
    RequestSave,
    Wait,
    Confirm,
}

/// A double-click on Close isn't permission to skip an outstanding save.
/// Never force a close automatically, even if the renderer stops responding.
pub(crate) fn attempt(started: Option<Instant>, now: Instant) -> Close {
    match started {
        None => Close::RequestSave,
        Some(start) if now.saturating_duration_since(start) < Duration::from_secs(15) => {
            Close::Wait
        }
        Some(_) => Close::Confirm,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BrowserKey {
    Letter(char),
    F5,
    F6,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BrowserCommand {
    Address,
    Back,
    Forward,
    Reload,
    Close,
    Cycle { reverse: bool },
}

/// True keyboard shortcuts only. Ctrl+Alt is often AltGr (text input), not
/// Ctrl; Shift+Ctrl+W must never silently discard a session. GDK key values
/// carry the current layout whereas Win32 virtual letter keys are Latin.
pub(crate) fn browser_command(
    key: BrowserKey,
    ctrl: bool,
    alt: bool,
    shift: bool,
) -> Option<BrowserCommand> {
    use BrowserCommand::*;
    use BrowserKey::*;
    match (key, ctrl, alt, shift) {
        (F5, false, false, false) => Some(Reload),
        (F6, false, false, reverse) => Some(Cycle { reverse }),
        (Left, false, true, false) => Some(Back),
        (Right, false, true, false) => Some(Forward),
        (Letter('w' | 'W' | 'ц' | 'Ц'), true, false, false) => Some(Close),
        (Letter('l' | 'L' | 'д' | 'Д'), true, false, false) => Some(Address),
        (Letter('r' | 'R' | 'к' | 'К'), true, false, false) => Some(Reload),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_browser_never_inherits_dwm_glass_or_inactive_fade() {
        for glass in [false, true] {
            for opacity in [0.18, 0.35, 1.0] {
                for supported in [false, true] {
                    let plan = WindowsSurface::plan(glass, false, opacity, true, supported);
                    assert_eq!(plan, WindowsSurface::OPAQUE);
                }
                assert_eq!(
                    WindowsSurface::plan(glass, false, opacity, false, false),
                    WindowsSurface::OPAQUE
                );
            }
        }
    }

    #[test]
    fn windows_glass_is_opt_in_and_resumes_only_if_still_requested() {
        let board = |glass| WindowsSurface::plan(glass, false, 1.0, false, true);
        assert_eq!(board(false), WindowsSurface::OPAQUE);
        let clear = board(true);
        assert!(clear.glass);
        assert_eq!(WindowsSurface::plan(true, false, 0.35, false, true), clear);
        assert_eq!(
            WindowsSurface::plan(false, false, 0.35, false, true).opacity,
            0.35
        );
        for latest in [false, true] {
            let browser = WindowsSurface::plan(latest, false, 0.35, true, true);
            assert_eq!(browser, WindowsSurface::OPAQUE);
            assert_eq!(board(latest).glass, latest);
        }
    }

    #[test]
    fn desktop_requires_both_flags_and_a_composited_board() {
        for enabled in [false, true] {
            for desktop in [false, true] {
                for browser in [false, true] {
                    for composited in [false, true] {
                        let plan =
                            WindowsSurface::plan(enabled, desktop, 0.18, browser, composited);
                        let active = enabled && !browser && composited;
                        assert_eq!(plan.glass, active);
                        assert_eq!(plan.desktop, desktop && active);
                        if desktop || browser || !composited || active {
                            assert_eq!(plan.opacity, 1.0);
                        }
                        if desktop && !active {
                            assert_eq!(plan, WindowsSurface::OPAQUE);
                        }
                    }
                }
            }
        }
        let board = WindowsSurface::plan(true, true, 1.0, false, true);
        let legacy = WindowsSurface::plan(true, false, 1.0, false, true);
        assert_ne!(board, legacy, "changing material must reapply the surface");
        for applied in [false, true] {
            assert_eq!(
                desktop_status(applied),
                json!({
                    "supported":applied, "enabled":applied, "blur":applied, "desktop":applied
                })
            );
        }
    }

    #[test]
    fn browser_shortcuts_work_in_both_layouts_without_capturing_altgr() {
        use BrowserCommand::*;
        use BrowserKey::*;
        for (chars, action) in [("WwЦц", Close), ("RrКк", Reload), ("LlДд", Address)] {
            for ch in chars.chars() {
                assert_eq!(
                    browser_command(Letter(ch), true, false, false),
                    Some(action)
                );
                assert_eq!(browser_command(Letter(ch), true, true, false), None);
                assert_eq!(browser_command(Letter(ch), true, false, true), None);
                assert_eq!(browser_command(Letter(ch), false, false, false), None);
            }
        }
        assert_eq!(browser_command(F5, false, false, false), Some(Reload));
        assert_eq!(
            browser_command(F6, false, false, false),
            Some(Cycle { reverse: false })
        );
        assert_eq!(
            browser_command(F6, false, false, true),
            Some(Cycle { reverse: true })
        );
        assert_eq!(browser_command(Left, false, true, false), Some(Back));
        assert_eq!(browser_command(Right, false, true, false), Some(Forward));
        assert_eq!(browser_command(Left, true, true, false), None);
        assert_eq!(browser_command(F6, true, false, false), None);
    }

    #[test]
    fn compositor_failure_does_not_claim_glass_or_desktop_blur() {
        for enabled in [false, true] {
            assert_eq!(
                glass_status(enabled, false),
                json!({
                    "supported": false, "enabled": false, "blur": false
                })
            );
            assert_eq!(
                glass_status(enabled, true),
                json!({
                    "supported": true, "enabled": enabled, "blur": false
                })
            );
        }
    }

    #[test]
    fn small_work_areas_and_fractional_monitor_changes_never_clip_minimum_frame() {
        for dpi in [0, 96, 110, 120, 144, 168, 192, 240, 288, 384, i32::MAX] {
            for room in [1, 200, 320, 480, 568, 768, 900, 1366, 3840, 7680] {
                for (minimum, default) in [(900, 1440), (600, 920)] {
                    let small = fit(minimum, room, dpi);
                    let initial = fit(default, room, dpi);
                    assert!((1..=room).contains(&initial));
                    assert!((1..=initial).contains(&small));
                }
            }
        }
        assert_eq!(fit(900, 1440, 120), 1125);
        assert_eq!(fit(600, 728, 144), 728);
    }

    #[test]
    fn request_then_wait_then_offer_an_explicit_choice() {
        let now = Instant::now();
        assert_eq!(attempt(None, now), Close::RequestSave);
        assert_eq!(attempt(Some(now), now), Close::Wait);
        assert_eq!(
            attempt(Some(now), now + Duration::from_millis(14999)),
            Close::Wait
        );
        assert_eq!(
            attempt(Some(now), now + Duration::from_secs(15)),
            Close::Confirm
        );
        assert_eq!(
            attempt(Some(now), now + Duration::from_secs(600)),
            Close::Confirm
        );
    }
}
