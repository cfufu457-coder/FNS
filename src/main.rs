#![cfg_attr(windows, windows_subsystem = "windows")]
//! FNS desktop. The embedded view owns rendering and editing. Rust owns the
//! workspace, import/export, persistence, lifecycle and the native windows.

use std::{env, path::PathBuf, process::ExitCode};

mod autostart;
mod bridge;
mod canvas;
mod modules;
mod desktop_window;
mod exports;
#[cfg(not(feature = "android-jni"))]
mod note_media;
mod storage;
use bridge::{Action, App, event};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as desktop;

#[cfg(target_os = "linux")]
mod linux_browser;
#[cfg(target_os = "linux")]
mod linux_palette;

#[cfg(any(windows, test))]
mod browser_photo_codec;
#[cfg(windows)]
mod browser_win;
#[cfg(windows)]
mod loader;
#[cfg(windows)]
mod win32;
#[cfg(windows)]
mod win_clipboard;
#[cfg(windows)]
mod win_fonts;
#[cfg(windows)]
use win32 as desktop;

#[cfg(not(any(windows, target_os = "linux")))]
compile_error!("FNS Desktop supports Windows and Linux.");

const HTML: &str = include_str!("../assets/index.html");
#[cfg(target_os = "linux")]
const ICON: &[u8] = include_bytes!("../assets/icon.png");

fn data_root() -> Result<PathBuf, String> {
    let dir = |name| {
        env::var_os(name)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    };
    #[cfg(windows)]
    let path = dir("LOCALAPPDATA").map(|p| p.join("FNS-Rust"));
    #[cfg(target_os = "linux")]
    let path = dir("XDG_DATA_HOME")
        .or_else(|| dir("HOME").map(|p| p.join(".local/share")))
        .map(|p| p.join("fns-rust"));
    path.ok_or_else(|| "FNS: не удалось определить папку данных пользователя.".to_owned())
}

fn start() -> Result<(), String> {
    let storage = storage::Storage::open(&data_root()?)?;
    desktop::run(App::new(storage)?)
}

// The separate Linux browser process branches before loading or locking
// the workspace. A malformed invocation must not open the board instead.
#[cfg(target_os = "linux")]
fn start_linux() -> Result<(), String> {
    let mut args = env::args_os().skip(1);
    if args.next().is_some_and(|arg| arg == "--browser") {
        linux_browser::run_browser(linux_palette::Palette::from_args(args)?)
    } else {
        start()
    }
}

fn main() -> ExitCode {
    #[cfg(target_os = "linux")]
    let result = start_linux();
    #[cfg(windows)]
    let result = start();
    if let Err(message) = result {
        desktop::alert(&message);
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
