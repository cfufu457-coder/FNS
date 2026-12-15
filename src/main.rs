#![cfg_attr(windows, windows_subsystem = "windows")]
//! FNS desktop. The embedded view owns rendering and editing. Rust owns the
//! workspace, import/export, persistence, lifecycle and the native windows.

use std::{env, path::PathBuf, process::ExitCode};

mod autostart;
mod bridge;
mod exports;
mod storage;
use bridge::{Action, App, event};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as desktop;

#[cfg(windows)]
mod loader;
#[cfg(windows)]
mod win32;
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

fn main() -> ExitCode {
    if let Err(message) = start() {
        desktop::alert(&message);
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
