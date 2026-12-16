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

#[cfg(target_os = "linux")]
mod linux_browser;

#[cfg(windows)]
mod browser_win;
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

// Only the Linux WebKit host still uses an independent browser process.
// The child branches before loading or locking the workspace.
#[cfg(target_os = "linux")]
fn launch_browser() -> Result<(), String> {
    use std::process::{Command, Stdio};
    // Starting the native window is occasional. A reaper thread owns the
    // child handle so exiting the window does not leak zombie processes.
    let mut child = Command::new(env::current_exe().map_err(|e| e.to_string())?)
        .arg("--browser")
        .stdin(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("fns-browser-wait".into())
        .spawn(move || {
            let _ = child.wait();
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(target_os = "linux")]
fn start_linux() -> Result<(), String> {
    let mut args = env::args_os().skip(1);
    let browser = args.next().is_some_and(|arg| arg == "--browser") && args.next().is_none();
    if browser {
        linux_browser::run_browser(None)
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
