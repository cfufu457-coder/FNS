//! Private stdin/stdout harness for tests/ui/smoke.py. The app does not link it.
//! The caller supplies an empty directory for a fresh, disposable workspace.
#![allow(dead_code)]
#[path = "../src/bridge.rs"]
mod bridge;
#[path = "../src/storage.rs"]
mod storage;

use bridge::{Action, App};
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};

fn main() -> Result<(), String> {
    let dir = PathBuf::from(std::env::args_os().nth(1).ok_or("Missing test directory")?);
    if !dir.is_dir() || dir.read_dir().map_err(|e| e.to_string())?.next().is_some() {
        return Err("Supply an empty directory used only by this test".into());
    }
    let mut app = App::new(storage::Storage::open(&dir)?)?;
    let out = io::stdout();
    let mut output = out.lock();
    for line in io::stdin().lock().lines() {
        let request = line.map_err(|e| e.to_string())?;
        let mut reply = None;
        let action = match app.receive(&request) {
            Action::None => "queued",
            Action::Eval(js) => {
                reply = Some(js);
                "eval"
            }
            Action::Top(true) => "pin",
            Action::Top(false) => "unpin",
            Action::Opacity(opacity) => {
                assert!((0.12..=1.0).contains(&opacity));
                "opacity"
            }
            Action::CancelClose => "cancel",
            Action::Close => {
                writeln!(output, r#"{{"action":"close"}}"#).map_err(|e| e.to_string())?;
                output.flush().map_err(|e| e.to_string())?;
                break;
            }
            Action::Export { id, name, bytes } => {
                assert!(name.ends_with(".fns.json"));
                // No dialog: never use any page-provided name as a path.
                app.export_to(id, Some(dir.join("export.fns.json")), bytes);
                "export"
            }
        };
        let started = Instant::now();
        let js = loop {
            if let Some(result) = reply.take().or_else(|| app.next_reply()) {
                break result;
            }
            if started.elapsed() > Duration::from_secs(8) {
                return Err("No FNS reply within eight seconds".into());
            }
            std::thread::sleep(Duration::from_millis(1));
        };
        let line = serde_json::json!({"action":action,"js":js});
        writeln!(output, "{line}").map_err(|e| e.to_string())?;
        output.flush().map_err(|e| e.to_string())?;
    }
    Ok(())
}
