//! Small, closed message protocol. The view cannot specify a filesystem path,
//! run a command or ask the host to fetch a URL. Native file dialogs supply
//! export paths. A single worker owns Storage, serializing reads and writes.
use crate::storage::{self, Storage};
use serde::Deserialize;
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
    Close,
    CancelClose,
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
}

enum Job {
    Load,
    Save(String),
    Import(String),
    Export(PathBuf, Vec<u8>),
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

fn suggested_filename(name: &str) -> String {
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
    format!("{}.fns.json", if reserved { "board" } else { base })
}

fn export_action(id: u64, raw: &str) -> Result<Action, String> {
    if raw.len() > storage::MAX_BYTES + 1024 {
        return Err("Доска слишком большая для экспорта.".to_owned());
    }
    let Export { name, content } =
        serde_json::from_str(raw).map_err(|_| "Неверные данные экспорта.")?;
    if content.get("app").and_then(Value::as_str) != Some("FNS")
        || !content["board"]["notes"].is_array()
        || !content["board"]["links"].is_array()
    {
        return Err("Не удалось подготовить доску.".to_owned());
    }
    let bytes = serde_json::to_vec(&content).map_err(|e| e.to_string())?;
    if bytes.len() > storage::MAX_BYTES {
        return Err("Доска слишком большая для экспорта.".to_owned());
    }
    Ok(Action::Export {
        id,
        name: suggested_filename(&name),
        bytes,
    })
}

pub(crate) struct App {
    jobs: Option<SyncSender<(u64, Job)>>,
    results: Receiver<String>,
    pending: VecDeque<String>,
    worker: Option<JoinHandle<()>>,
    ready: bool,
}

impl App {
    pub(crate) fn new(mut store: Storage) -> Result<Self, String> {
        // Bound the command queue even if the renderer floods us with images.
        let (jobs, input) = mpsc::sync_channel::<(u64, Job)>(3);
        let (output, results) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("fns-storage".into())
            .spawn(move || {
                for (id, job) in input {
                    let response = reply(id, perform(&mut store, job));
                    if output.send(response).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            jobs: Some(jobs),
            results,
            pending: VecDeque::new(),
            worker: Some(worker),
            ready: false,
        })
    }

    pub(crate) fn is_ready(&self) -> bool {
        self.ready
    }

    pub(crate) fn next_reply(&mut self) -> Option<String> {
        self.pending
            .pop_front()
            .or_else(|| self.results.try_recv().ok())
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
            "import" if self.ready => return self.enqueue(id, Job::Import(data.to_owned())),
            "export" if self.ready => return export_action(id, data),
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
        let receive = |a: &mut App| a.results.recv_timeout(Duration::from_secs(8)).unwrap();
        assert_eq!(receive(&mut app), reply(5, Ok(Value::Null)));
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
        let Action::Export { id, name, bytes } = app.receive(&call(8, "export", data)) else {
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
