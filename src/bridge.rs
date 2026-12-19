//! Small, closed message protocol. The view cannot specify a filesystem path,
//! run a command or ask the host to fetch a URL. Native file dialogs supply
//! export paths. A single worker owns Storage, serializing reads and writes.
use crate::{
    exports,
    storage::{self, Storage},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, value::RawValue};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::thread::{self, JoinHandle};

const MAX_REQUEST: usize = storage::MAX_BYTES * 2 + 2 * 1024 * 1024;
const MAX_JS_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Debug)]
pub(crate) enum Action {
    None,
    Eval(String),
    Top(bool),
    Opacity(f64),
    Glass {
        id: u64,
        enabled: bool,
        blur: u8,
        desktop: bool,
    },
    Close,
    CancelClose,
    OpenFontCatalog,
    ListSystemFonts {
        id: u64,
    },
    OpenCreatorTwitch,
    OpenBrowser,
    ReadBrowserPhoto {
        id: u64,
    },
    #[cfg(not(feature = "android-jni"))]
    PickNoteVideo {
        id: u64,
    },
    #[cfg(not(feature = "android-jni"))]
    PickCanvasProject { id: u64, request: crate::canvas::project::Request, generation: u64 },
    OpenExactAlarmSettings,
    Autostart {
        id: u64,
        change: Option<bool>,
    },
    Speak {
        id: u64,
        text: String,
        locale: String,
    },
    Reminders {
        id: u64,
        alarms: Vec<Alarm>,
    },
    Export {
        id: u64,
        name: String,
        bytes: Vec<u8>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope<'a> {
    id: u64,
    cmd: &'a str,
    #[serde(default, borrow)]
    data: Option<&'a RawValue>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Import {
    current: Value,
    incoming: Value,
    name: String,
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Export {
    name: String,
    content: Value,
    #[serde(default)]
    format: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Speech {
    text: String,
    locale: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Glass {
    enabled: bool,
    blur: u8,
    // Legacy callers only ever requested an alpha surface.
    #[serde(default)]
    desktop: bool,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Alarm {
    id: String,
    due_at: u64,
}

enum Job {
    #[cfg(not(feature = "android-jni"))]
    Canvas(String),
    #[cfg(not(feature = "android-jni"))]
    ImportNoteVideo(PathBuf),
    #[cfg(not(feature = "android-jni"))]
    ChooseCanvasProject(crate::canvas::project::Request),
    #[cfg(not(feature = "android-jni"))]
    ImportCanvasProject(crate::canvas::project::Request, u64, PathBuf),
    Load,
    Save(String),
    Import(String),
    Export(PathBuf, Vec<u8>),
    PrepareExport(String),
}

fn perform(store: &mut Storage, job: Job) -> Result<Value, String> {
    match job {
        Job::Load => Ok(store.load()?.unwrap_or(Value::Null)),
        Job::Save(text) => {
            let workspace =
                serde_json::from_str(&text).map_err(|_| "Некорректный формат данных доски.")?;
            store.save(workspace)?;
            Ok(Value::Null)
        }
        Job::Import(text) => {
            let Import {
                current,
                incoming,
                name,
                x,
                y,
            } = serde_json::from_str(&text).map_err(|_| "Некорректный формат файла FNS.")?;
            store.import(current, incoming, name, x, y)
        }
        Job::Export(path, bytes) => {
            storage::export(&path, &bytes)?;
            Ok(Value::Bool(true))
        }
        Job::PrepareExport(_) => unreachable!("prepared by the job loop"),
        #[cfg(not(feature = "android-jni"))]
        Job::Canvas(_) | Job::ChooseCanvasProject(_) | Job::ImportCanvasProject(..) => unreachable!("handled by the canvas host"),
        #[cfg(not(feature = "android-jni"))]
        Job::ImportNoteVideo(path) => store.import_note_video(&path),
    }
}

// Encode host data as JSON, then as a string literal passed to JSON.parse.
// In particular, "__proto__" is a normal data property, never a JS setter.
// No imported value or path is inserted verbatim into executable code.
fn reply(id: u64, result: Result<Value, String>) -> String {
    let ok = result.is_ok();
    let value = result.unwrap_or_else(Value::String);
    let json = Value::String(value.to_string())
        .to_string()
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    format!("window.__fnsReply?.({id},{ok},JSON.parse({json}));")
}

pub(crate) fn event(kind: &str) -> String {
    format!("window.__fnsEvent?.({});", Value::String(kind.to_owned()))
}

fn suggested_filename_with_suffix(name: &str, suffix: &str) -> String {
    let mut clean = String::new();
    for c in name.chars() {
        if c.is_control()
            || r#"\/:*?"<>|"#.contains(c)
            || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        {
            continue;
        }
        if clean.len() + c.len_utf8() > 160 {
            break;
        }
        clean.push(c);
    }
    let base = clean.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let first = base
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let reserved = matches!(
        first.as_str(),
        "" | "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) || (first.len() == 4
        && (first.starts_with("COM") || first.starts_with("LPT"))
        && first.as_bytes()[3].is_ascii_digit());
    format!("{}{suffix}", if reserved { "board" } else { base })
}

#[cfg(test)]
fn suggested_filename(name: &str) -> String {
    suggested_filename_with_suffix(name, ".fns.json")
}

fn export_action(id: u64, raw: &str) -> Result<Action, String> {
    if raw.len() > storage::MAX_BYTES + 1048576 {
        return Err("Доска слишком большая для экспорта.".to_owned());
    }
    let Export {
        name,
        mut content,
        format,
    } = serde_json::from_str(raw).map_err(|_| "Неверные данные экспорта.")?;
    let (suffix, bytes) = if let Some(fmt) = format.as_deref().filter(|s| *s != "json") {
        let info = exports::format_info(fmt).ok_or("Неизвестный формат экспорта.")?;
        (
            format!(".{}", info.extension.trim_start_matches('.')),
            exports::render(fmt, &content)?,
        )
    } else {
        let suffix = match content.get("format").and_then(Value::as_str) {
            Some("fns-workspace") => {
                storage::validate_export_workspace(&content)?;
                ".fns-backup.json"
            }
            Some("fns-note") => {
                storage::validate_export_note(&mut content)?;
                ".fns-note.json"
            }
            _ => {
                storage::validate_export_board(&content)?;
                ".fns.json"
            }
        };
        (
            suffix.to_owned(),
            serde_json::to_vec(&content).map_err(|e| e.to_string())?,
        )
    };
    if bytes.len() > storage::MAX_BYTES {
        return Err("Доска слишком большая для экспорта.".to_owned());
    }
    Ok(Action::Export {
        id,
        name: suggested_filename_with_suffix(&name, &suffix),
        bytes,
    })
}

pub(crate) struct App {
    #[cfg(not(feature = "android-jni"))]
    pub(crate) binary: crate::canvas::binary::BinaryAssets,
    #[cfg(not(feature = "android-jni"))]
    pub(crate) note_media: crate::note_media::MediaStore,
    jobs: Option<SyncSender<(u64, Job)>>,
    results: Receiver<Action>,
    pending: VecDeque<String>,
    actions: VecDeque<Action>,
    worker: Option<JoinHandle<()>>,
    ready: bool,
}

impl App {
    pub(crate) fn new(mut store: Storage) -> Result<Self, String> {
        // Bound the command queue even if the renderer floods us with images.
        let (jobs, input) = mpsc::sync_channel::<(u64, Job)>(3);
        let (output, results) = mpsc::channel();
        #[cfg(not(feature = "android-jni"))]
        let binary = crate::canvas::binary::BinaryAssets::default();
        #[cfg(not(feature = "android-jni"))]
        let pool = binary.clone();
        #[cfg(not(feature = "android-jni"))]
        let note_media = store.note_media();
        let worker = thread::Builder::new()
            .name("fns-storage".into())
            .spawn(move || {
                #[cfg(not(feature = "android-jni"))]
                let mut canvas = crate::canvas::host::Host::with_binary(pool.clone());
                for (id, job) in input {
                    let response = match job {
                        #[cfg(not(feature = "android-jni"))]
                        Job::Canvas(text) => Action::Eval(reply(id, canvas.handle(&text))),
                        #[cfg(not(feature = "android-jni"))]
                        Job::ChooseCanvasProject(request) => {
                            use crate::canvas::project::{valid_bytes, Operation};
                            let action = match request.operation {
                                Operation::Open => canvas.project_generation(&request).map(|generation| Action::PickCanvasProject { id, request, generation }),
                                Operation::Save => canvas.project_export(&request).and_then(|bytes| {
                                    if !valid_bytes(&bytes) {
                                        return Err("Не удалось собрать проект OpenRaster (до 16 МиБ)".into());
                                    }
                                    Ok(Action::Export { id, name: "FLS.ora".into(), bytes })
                                }),
                            };
                            action.unwrap_or_else(|e| Action::Eval(reply(id, Err(e))))
                        }
                        #[cfg(not(feature = "android-jni"))]
                        Job::ImportCanvasProject(request, generation, path) => Action::Eval(reply(id,
                            crate::canvas::project::read(&path).and_then(|bytes| canvas.project_import(&request, generation, &bytes)))),

                        #[cfg(not(feature = "android-jni"))]
                        Job::Load => Action::Eval(reply(id, store.load().and_then(|v|{
                            let mut v=v.unwrap_or(Value::Null);let refs=pool.compact(&mut v)?;pool.checkpoint(refs); Ok(v)
                        }))),
                        #[cfg(not(feature = "android-jni"))]
                        Job::Save(text) => Action::Eval(reply(id,(||{
                            let mut v:Value=serde_json::from_str(&text).map_err(|e|e.to_string())?;
                            let refs=pool.expand(&mut v)?;store.save(v)?;pool.checkpoint(refs);Ok(Value::Null)
                        })())),
                        #[cfg(not(feature = "android-jni"))]
                        Job::Import(text) => Action::Eval(reply(id,(||{
                            let mut data:Import=serde_json::from_str(&text).map_err(|e|e.to_string())?;
                            pool.expand(&mut data.current)?;
                            let mut out=store.import(data.current,data.incoming,data.name,data.x,data.y)?;
                            pool.compact(&mut out)?;Ok(out)
                        })())),
                        #[cfg(not(feature = "android-jni"))]
                        Job::PrepareExport(text) => (||{
                            let mut v:Value=serde_json::from_str(&text).map_err(|e|e.to_string())?;
                            pool.expand(&mut v)?;export_action(id,&v.to_string())
                        })().unwrap_or_else(|error| Action::Eval(reply(id, Err(error)))),
                        #[cfg(feature = "android-jni")]
                        Job::PrepareExport(text) => export_action(id, &text)
                            .unwrap_or_else(|error| Action::Eval(reply(id, Err(error)))),
                        _ => Action::Eval(reply(id, perform(&mut store, job))),
                    };
                    if output.send(response).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            #[cfg(not(feature = "android-jni"))]
            binary,
            #[cfg(not(feature = "android-jni"))]
            note_media,
            jobs: Some(jobs),
            results,
            pending: VecDeque::new(),
            actions: VecDeque::new(),
            worker: Some(worker),
            ready: false,
        })
    }

    pub(crate) fn is_ready(&self) -> bool {
        self.ready
    }

    pub(crate) fn next_reply(&mut self) -> Option<String> {
        if let Some(reply) = self.pending.pop_front() {
            return Some(reply);
        }
        while let Ok(action) = self.results.try_recv() {
            if let Action::Eval(reply) = action {
                return Some(reply);
            }
            self.actions.push_back(action);
        }
        None
    }

    pub(crate) fn next_action(&mut self) -> Option<Action> {
        self.actions.pop_front()
    }

    pub(crate) fn reminders_result(&mut self, id: u64, result: Result<Value, String>) {
        self.platform_result(id, result);
    }

    pub(crate) fn platform_result(&mut self, id: u64, result: Result<Value, String>) {
        self.pending.push_back(reply(id, result));
    }

    #[cfg(feature = "android-jni")]
    pub(crate) fn external_export_result(&mut self, id: u64, result: Result<bool, String>) {
        self.pending.push_back(reply(id, result.map(Value::Bool)));
    }

    fn enqueue(&self, id: u64, job: Job) -> Result<Action, String> {
        let tx = self.jobs.as_ref().ok_or("Приложение закрывается.")?;
        tx.try_send((id, job)).map_err(|e| match e {
            mpsc::TrySendError::Full(_) => "Хранилище занято. Повторите сохранение.",
            mpsc::TrySendError::Disconnected(_) => "Хранилище недоступно.",
        })?;
        Ok(Action::None)
    }

    pub(crate) fn export_to(&mut self, id: u64, path: Option<PathBuf>, bytes: Vec<u8>) {
        let result = if let Some(path) = path {
            match self.enqueue(id, Job::Export(path, bytes)) {
                Ok(_) => return,
                Err(err) => Err(err),
            }
        } else {
            Ok(Value::Bool(false))
        };
        self.pending.push_back(reply(id, result));
    }

    #[cfg(not(feature = "android-jni"))]
    pub(crate) fn note_video_from(&mut self, id: u64, path: Option<PathBuf>) {
        let result = if let Some(path) = path {
            match self.enqueue(id, Job::ImportNoteVideo(path)) {
                Ok(_) => return,
                Err(err) => Err(err),
            }
        } else {
            Ok(Value::Null)
        };
        self.platform_result(id, result);
    }

    #[cfg(not(feature = "android-jni"))]
    pub(crate) fn canvas_project_from(&mut self, id: u64, request: crate::canvas::project::Request, generation: u64, path: Option<PathBuf>) {
        let result = if let Some(path) = path {
            match self.enqueue(id, Job::ImportCanvasProject(request, generation, path)) {
                Ok(_) => return,
                Err(err) => Err(err),
            }
        } else {
            Ok(Value::Bool(false))
        };
        self.platform_result(id, result);
    }

    pub(crate) fn receive(&mut self, message: &str) -> Action {
        if message.len() > MAX_REQUEST {
            return Action::None;
        }
        let Ok(request) = serde_json::from_str::<Envelope>(message) else {
            return Action::None;
        };
        let id = request.id;
        if id > MAX_JS_INTEGER {
            return Action::None;
        }
        match self.dispatch(request) {
            Ok(action) => action,
            Err(error) => Action::Eval(reply(id, Err(error))),
        }
    }

    fn dispatch(&mut self, request: Envelope<'_>) -> Result<Action, String> {
        let id = request.id;
        let data = request.data.map_or("null", RawValue::get);
        let response = match request.cmd {
            "load" if data == "null" => {
                self.ready = true;
                return self.enqueue(id, Job::Load);
            }
            "save" if self.ready => {
                if data.len() > storage::MAX_BYTES {
                    return Err("Хранилище переполнено.".into());
                }
                return self.enqueue(id, Job::Save(data.to_owned()));
            }
            #[cfg(not(feature = "android-jni"))]
            "canvas" if self.ready && data.len() < 37 * 1024 * 1024 => return self.enqueue(id, Job::Canvas(data.to_owned())),
            #[cfg(not(feature = "android-jni"))]
            "pick_note_video" if self.ready && data == "null" => return Ok(Action::PickNoteVideo { id }),
            #[cfg(not(feature = "android-jni"))]
            "canvas_project" if self.ready => return self.enqueue(id, Job::ChooseCanvasProject(crate::canvas::project::Request::parse(data)?)),

            "import" if self.ready => return self.enqueue(id, Job::Import(data.to_owned())),
            "export" if self.ready => {
                if data.len() > storage::MAX_BYTES + 1048576 {
                    return Err("Доска слишком большая для экспорта.".into());
                }
                return self.enqueue(id, Job::PrepareExport(data.to_owned()));
            }
            "syncReminders" if self.ready => {
                if data.len() > 384 * 1024 {
                    return Err("Слишком много напоминаний.".into());
                }
                let alarms: Vec<Alarm> =
                    serde_json::from_str(data).map_err(|_| "Некорректный список напоминаний.")?;
                let mut unique = std::collections::HashSet::new();
                if alarms.len() > 2048
                    || alarms.iter().any(|a| {
                        a.due_at > 253402300799999
                            || a.due_at == 0
                            || a.id.is_empty()
                            || a.id.len() > 128
                            || !a
                                .id
                                .bytes()
                                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
                            || !unique.insert(a.id.as_str())
                    })
                {
                    return Err("Некорректный список напоминаний.".into());
                }
                return Ok(Action::Reminders { id, alarms });
            }
            "fontCatalog" if data == "null" => Action::OpenFontCatalog,
            "listSystemFonts" if self.ready && data == "null" => {
                return Ok(Action::ListSystemFonts { id });
            }
            "openCreatorTwitch" if data == "null" => Action::OpenCreatorTwitch,
            "openBrowser" if self.ready && data == "null" => Action::OpenBrowser,
            "readBrowserPhoto" if self.ready && data == "null" => {
                return Ok(Action::ReadBrowserPhoto { id });
            }
            "openExactAlarmSettings" if data == "null" => Action::OpenExactAlarmSettings,
            "getAutostart" if self.ready && data == "null" => {
                return Ok(Action::Autostart { id, change: None });
            }
            "setAutostart" if self.ready => {
                let enabled: bool = serde_json::from_str(data)
                    .map_err(|_| "Некорректный переключатель автозапуска.")?;
                return Ok(Action::Autostart {
                    id,
                    change: Some(enabled),
                });
            }
            "speak" if self.ready && data.len() < 2048 => {
                let speech: Speech =
                    serde_json::from_str(data).map_err(|_| "Не удалось озвучить реплику.")?;
                let text = speech.text.trim();
                let locale = speech.locale.to_ascii_lowercase();
                if text.is_empty()
                    || text.chars().count() > 200
                    || text.chars().any(|c| c.is_control() && !c.is_whitespace())
                    || !["ru", "be", "en", "de", "fr", "zh", "hi", "ja"]
                        .contains(&locale.split('-').next().unwrap_or(""))
                    || locale.len() > 20
                    || !locale
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
                {
                    return Err("Не удалось озвучить реплику.".into());
                }
                return Ok(Action::Speak {
                    id,
                    text: text.to_owned(),
                    locale,
                });
            }
            "glass" if data.len() <= 128 && data.starts_with('{') => {
                let Glass {
                    enabled,
                    blur,
                    desktop,
                } = serde_json::from_str(data).map_err(|_| "Неверные настройки стекла.")?;
                if blur > 32 {
                    return Err("Неверная интенсивность размытия.".into());
                }
                // The native host, not the dispatcher, reports whether this
                // window actually supports transparency. No paths or CSS.
                return Ok(Action::Glass {
                    id,
                    enabled,
                    blur,
                    desktop,
                });
            }
            "top" => {
                Action::Top(serde_json::from_str::<bool>(data).map_err(|_| "Неверный режим окна.")?)
            }
            "opacity" => {
                let v: f64 = serde_json::from_str(data).map_err(|_| "Неверная прозрачность.")?;
                if !v.is_finite() {
                    return Err("Неверная прозрачность.".to_owned());
                }
                Action::Opacity(v.clamp(0.12, 1.0))
            }
            "close" if data == "null" => return Ok(Action::Close),
            "cancelClose" if data == "null" => Action::CancelClose,
            _ => return Err("Команда недоступна.".to_owned()),
        };
        self.pending.push_back(reply(id, Ok(Value::Null)));
        Ok(response)
    }
}

impl Drop for App {
    fn drop(&mut self) {
        // Stop accepting jobs, then finish the writes accepted before native close.
        self.jobs.take();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{fs, time::Duration};

    #[test]
    fn glass_uses_a_closed_payload_and_replies_only_after_the_host() {
        let root = std::env::temp_dir().join(format!("fns-glass-test-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let mut app = App::new(Storage::open(&root).unwrap()).unwrap();
        let call = |data| json!({"id":4,"cmd":"glass","data":data}).to_string();
        for enabled in [false, true] {
            for blur in [0u8, 1, 16, 32] {
                let action = app.receive(&call(json!({"enabled":enabled, "blur":blur})));
                assert!(
                    matches!(action, Action::Glass {id: 4, enabled: e, blur: b, desktop: false}
                    if e == enabled && b == blur)
                );
                assert!(app.next_reply().is_none());
                for desktop in [false, true] {
                    let action = app.receive(&call(
                        json!({"enabled":enabled,"blur":blur,"desktop":desktop}),
                    ));
                    assert!(
                        matches!(action, Action::Glass {id: 4, enabled: e, blur: b, desktop: d}
                        if e == enabled && b == blur && d == desktop)
                    );
                    assert!(app.next_reply().is_none());
                }
            }
        }
        for invalid in [
            json!(null),
            json!({"enabled":true}),
            json!({"enabled":1, "blur":16}),
            json!({"enabled":false, "blur":-1}),
            json!({"enabled":false, "blur":33}),
            json!({"enabled":true, "blur":1.5}),
            json!({"enabled":true, "blur":1, "css":"#000"}),
            json!([true, 18, true]),
            json!({"enabled":true, "blur":18, "desktop":1}),
            json!({"enabled":true, "blur":18, "desktop":"true"}),
            json!({"enabled":true, "blur":18, "desktop":null}),
            json!({"enabled":true, "blur":18, "desktop":true, "wallpaper":"file:///x"}),
            json!({"enabled":"x".repeat(200), "blur":4}),
        ] {
            assert!(
                matches!(app.receive(&call(invalid)), Action::Eval(s) if s.contains("(4,false,"))
            );
        }
        assert!(matches!(
            app.receive(r#"{"id":4,"cmd":"glass","data":{"enabled":true,"blur":12,"desktop":false,"desktop":true}}"#),
            Action::Eval(s) if s.contains("(4,false,")
        ));
        app.platform_result(
            4,
            Ok(json!({"supported":false,"enabled":false,"blur":false})),
        );
        assert!(app.next_reply().unwrap().contains("(4,true,"));
        assert!(app.next_reply().is_none());
        drop(app);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn filenames_are_never_paths_or_reserved_devices() {
        assert_eq!(
            suggested_filename("Частное дело ⭐"),
            "Частное дело ⭐.fns.json"
        );
        for bad in ["../../../", r"NUL", "COM9", "con.foo", " LPT1. "] {
            assert_eq!(suggested_filename(bad), "board.fns.json");
        }
        let long = suggested_filename(&"🗺".repeat(300));
        assert!(long.len() <= 169);
        assert!(long.ends_with(".fns.json"));
    }

    #[test]
    fn single_board_export_rejects_broken_links_damaged_sketch_and_unrelated_data() {
        let mut export = json!({"name":"Доска","content":{"app":"FNS","board":{
            "notes":[{"id":"a"},{"id":"b"}],"links":[["a","b"]]
        }}});
        assert!(matches!(
            export_action(1, &export.to_string()),
            Ok(Action::Export { .. })
        ));
        export["content"]["board"]["links"] = json!([["a", "missing"]]);
        assert!(export_action(2, &export.to_string()).is_err());
        export["content"]["board"]["links"] = json!([]);
        export["content"]["board"]["sketch"] = json!([{}]);
        assert!(export_action(3, &export.to_string()).is_err());
        export["content"]["board"]["sketch"] = json!([]);
        export["content"]["settings"] = json!({"lang":"de"});
        assert!(export_action(4, &export.to_string()).is_err());
    }

    #[test]
    fn javascript_reply_is_data_not_source() {
        let value = json!({"__proto__": {"x": 1}, "name":"'\");alert(1)//\n</script>\u{2028}"});
        let s = reply(42, Ok(value.clone()));
        assert!(!s.contains("</script>"));
        let escaped = s
            .strip_prefix("window.__fnsReply?.(42,true,JSON.parse(")
            .unwrap()
            .strip_suffix("));")
            .unwrap();
        let json: String = serde_json::from_str(escaped).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&json).unwrap(), value);
    }

    #[test]
    fn ipc_closed_commands_writes_and_cancelled_export() {
        let root = std::env::temp_dir().join(format!("fns-ipc-test-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let mut app = App::new(Storage::open(&root).unwrap()).unwrap();
        let call = |id, cmd, data| json!({"id":id,"cmd":cmd,"data":data}).to_string();
        assert!(matches!(
            app.receive(&call(1, "openPath", json!("evil"))),
            Action::Eval(_)
        ));
        assert!(matches!(
            app.receive(&call(2, "opacity", json!(-44))),
            Action::Opacity(0.12)
        ));
        assert!(matches!(
            app.receive(&call(3, "opacity", json!(9))),
            Action::Opacity(1.0)
        ));
        assert!(matches!(
            app.receive(&call(4, "top", json!("yes"))),
            Action::Eval(_)
        ));
        assert!(matches!(
            app.receive(&call(5, "load", Value::Null)),
            Action::None
        ));
        let receive = |a: &mut App| {
            let Action::Eval(js) = a.results.recv_timeout(Duration::from_secs(8)).unwrap() else {
                panic!("expected eval reply");
            };
            js
        };
        assert_eq!(receive(&mut app), reply(5, Ok(Value::Null)));
        #[cfg(not(feature = "android-jni"))]
        {
            assert!(matches!(
                app.receive(&call(52, "pick_note_video", json!({"path":"not-from-picker"}))),
                Action::Eval(_)
            ));
            assert!(matches!(
                app.receive(&call(53, "pick_note_video", Value::Null)),
                Action::PickNoteVideo { id: 53 }
            ));
            let local = root.join("clip.mp4");
            fs::write(&local, b"\x00\x00\x00\x14ftypisom\x00\x00\x02\x00mp41").unwrap();
            app.note_video_from(53, Some(local));
            assert!(!app.pending.iter().any(|js| js.starts_with("window.__fnsReply?.(53,")),
                "picker must not acknowledge before native import");
            let result = receive(&mut app);
            assert!(result.contains("(53,true,") && result.contains("video_") && result.contains("clip.mp4"));
            assert!(!result.contains("base64"));
            assert!(matches!(
                app.receive(&call(54, "pick_note_video", Value::Null)),
                Action::PickNoteVideo { id: 54 }
            ));
            app.note_video_from(54, None);
            assert!(app.pending.contains(&reply(54, Ok(Value::Null))));
        }
        assert!(matches!(
            app.receive(&call(
                50,
                "openBrowser",
                json!({"url":"https://example.com"})
            )),
            Action::Eval(_)
        ));
        assert!(matches!(
            app.receive(&call(51, "openBrowser", Value::Null)),
            Action::OpenBrowser
        ));
        let db = json!({"boards":[],"boardLinks":[],"settings":{"lang":"ru"}});
        assert!(matches!(
            app.receive(&call(6, "save", db.clone())),
            Action::None
        ));
        assert!(matches!(
            app.receive(&call(7, "load", Value::Null)),
            Action::None
        ));
        assert_eq!(receive(&mut app), reply(6, Ok(Value::Null)));
        assert_eq!(receive(&mut app), reply(7, Ok(db)));
        let data = json!({"name":"Дело","content":{"app":"FNS","board":{"name":"Дело","notes":[],"links":[]}}});
        assert!(matches!(
            app.receive(&call(8, "export", data)),
            Action::None
        ));
        let Action::Export { id, name, bytes } =
            app.results.recv_timeout(Duration::from_secs(8)).unwrap()
        else {
            panic!("expected native export");
        };
        assert_eq!(name, "Дело.fns.json");
        app.export_to(id, None, bytes);
        assert!(app.pending.contains(&reply(8, Ok(Value::Bool(false)))));
        assert!(matches!(
            app.receive(&call(9, "close", Value::Null)),
            Action::Close
        ));
        drop(app);
        fs::remove_dir_all(&root).unwrap();
    }
}
