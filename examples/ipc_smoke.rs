//! Private stdin/stdout harness for tests/ui/smoke.py. The app does not link it.
//! The caller supplies an empty directory for a fresh, disposable workspace.
#![allow(dead_code)]
#[path = "../src/bridge.rs"]
mod bridge;
#[path = "../src/canvas/mod.rs"]
mod canvas;
#[path = "../src/modules/mod.rs"]
mod modules;
#[path = "../src/desktop_window.rs"]
mod desktop_window;
#[path = "../src/exports.rs"]
mod exports;
#[path = "../src/storage.rs"]
mod storage;
#[path = "../src/note_media.rs"]
mod note_media;

use bridge::{Action, App};
use serde_json::{Value, json};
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
    let mut stdout = out.lock();
    for line in io::stdin().lock().lines() {
        let request = line.map_err(|e| e.to_string())?;
        let mut action = app.receive(&request);
        let mut summary = "queued";
        let mut path = None;
        let mut alarm_count = None;
        let started = Instant::now();
        let reply = loop {
            match action {
                Action::None => (),
                Action::Eval(js) => break Some(js),
                Action::Top(value) => summary = if value { "pin" } else { "unpin" },
                Action::Opacity(opacity) => {
                    assert!((0.12..=1.0).contains(&opacity));
                    summary = "opacity";
                }
                Action::Glass {
                    id,
                    enabled,
                    blur,
                    desktop,
                } => {
                    assert!(blur <= 32);
                    summary = "glass";
                    let status = if desktop {
                        let acrylic =
                            std::env::var("FNS_TEST_DESKTOP_ACRYLIC").as_deref() == Ok("1");
                        desktop_window::desktop_status(enabled && acrylic)
                    } else {
                        let alpha = std::env::var("FNS_TEST_COMPOSITED").as_deref() == Ok("1");
                        desktop_window::glass_status(enabled, alpha)
                    };
                    app.platform_result(id, Ok(status));
                }
                Action::CancelClose => summary = "cancel",
                Action::Close => {
                    summary = "close";
                    break None;
                }
                Action::OpenExactAlarmSettings => summary = "exact-alarm-settings",
                Action::OpenBrowser => summary = "browser",
                Action::ReadBrowserPhoto { id } => {
                    summary = "browser-photo";
                    app.platform_result(id, Ok(serde_json::Value::Null));
                }
                Action::PickNoteVideo { id } => {
                    summary = "note-video";
                    // Only the harness caller can point to the fixture; the WebView never can.
                    let fixture = std::env::var_os("FNS_TEST_NOTE_VIDEO").map(PathBuf::from);
                    app.note_video_from(id, fixture);
                }
                Action::PickCanvasProject { id, request, generation } => {
                    summary = "canvas-project-open";
                    // Only the harness caller can provide the disposable picker fixture.
                    // An unset fixture emulates Cancel without modifying any document.
                    let fixture = std::env::var_os("FNS_TEST_OPEN_ORA").map(PathBuf::from);
                    app.canvas_project_from(id, request, generation, fixture);
                }
                Action::OpenFontCatalog => summary = "catalog", // Test never opens a browser.
                Action::ListSystemFonts { id } => {
                    summary = "system-fonts";
                    app.platform_result(id, Ok(json!([])));
                }
                Action::OpenCreatorTwitch => summary = "creator", // Test never opens a browser.
                Action::Autostart { id, change } => {
                    summary = "autostart";
                    app.platform_result(
                        id,
                        Ok(json!({"supported":true,"enabled":change.unwrap_or(false)})),
                    );
                }
                Action::Speak { id, text, locale } => {
                    summary = "speak";
                    drop((text, locale));
                    app.platform_result(id, Ok(json!(false)));
                }
                Action::Reminders { id, alarms } => {
                    summary = "reminders";
                    alarm_count = Some(alarms.len());
                    app.reminders_result(id, Ok(json!({"available":true,"exact":false})));
                }
                Action::Export { id, name, bytes } => {
                    // Simulate file dialog output with only the temporary test directory.
                    let extension = if name.ends_with(".fns-backup.json") {
                        "fns-backup.json"
                    } else if name.ends_with(".fns-note.json") {
                        "fns-note.json"
                    } else if name.ends_with(".fns.json") {
                        "fns.json"
                    } else {
                        name.rsplit_once('.')
                            .map(|(_, ext)| ext)
                            .ok_or("Missing extension")?
                    };
                    assert!(matches!(
                        extension,
                        "fns.json"
                            | "fns-note.json"
                            | "fns-backup.json"
                            | "pdf"
                            | "docx"
                            | "pptx"
                            | "txt"
                            | "md"
                            | "ora"
                    ));
                    let local = format!("export.{extension}");
                    let picked = !(extension == "ora" && std::env::var_os("FNS_TEST_CANCEL_ORA_SAVE").is_some());
                    app.export_to(id, picked.then(|| dir.join(&local)), bytes);
                    if picked {
                        path = Some(json!({"actual":local,"suggested":name}));
                    }
                    summary = "export";
                }
            };
            if let Some(result) = app.next_reply() {
                break Some(result);
            }
            if started.elapsed() > Duration::from_secs(8) {
                return Err("No FNS reply within eight seconds".into());
            }
            action = app.next_action().unwrap_or(Action::None);
            std::thread::sleep(Duration::from_millis(1));
        };
        let row: Value = json!({"action":summary,"js":reply,"file":path,"alarm_count":alarm_count});
        writeln!(stdout, "{row}").map_err(|e| e.to_string())?;
        stdout.flush().map_err(|e| e.to_string())?;
        if summary == "close" {
            break;
        }
    }
    Ok(())
}
