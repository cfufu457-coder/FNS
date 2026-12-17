//! JNI for the stock Android WebView shell. No pointer is stored in Java;
//! Java receives opaque handles and parsed host actions never contain JS paths.
use crate::{
    bridge::{Action, App},
    storage::Storage,
};
use jni::{
    JNIEnv,
    objects::{JByteArray, JClass},
    sys::{jboolean, jbyteArray, jlong},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, VecDeque},
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    ptr::null_mut,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicI64, Ordering},
    },
};

struct Session {
    root: PathBuf,
    app: App,
    ready: VecDeque<Action>,
    selected: Option<(u64, PathBuf)>,
    reminders: Option<u64>,
    speech: Option<u64>,
    browser_photo: Option<u64>,
    glass: VecDeque<(u64, bool)>,
}

impl Drop for Session {
    fn drop(&mut self) {
        if let Some((_, p)) = self.selected.take() {
            let _ = fs::remove_file(p);
        }
    }
}

fn sessions() -> &'static Mutex<HashMap<jlong, Session>> {
    static MAP: OnceLock<Mutex<HashMap<jlong, Session>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn valid_bytes(env: &JNIEnv<'_>, bytes: JByteArray<'_>, max: i32) -> Option<String> {
    let len = env.get_array_length(&bytes).ok()?;
    if len == 0 || len > max {
        return None;
    }
    String::from_utf8(env.convert_byte_array(&bytes).ok()?).ok()
}

fn open_session(root: PathBuf) -> Result<jlong, String> {
    static NEXT: AtomicI64 = AtomicI64::new(1);
    if !root.is_absolute() {
        return Err("Некорректная папка FNS".into());
    }
    let app = App::new(Storage::open(&root)?)?;
    let exports = root.join("android-export");
    fs::create_dir_all(&exports).map_err(|e| e.to_string())?;
    // The Rust workspace lock is held, so only this process can start a
    // session here. Discard stale private temp files from a previous hard stop.
    if let Ok(entries) = fs::read_dir(&exports) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            if name
                .to_str()
                .is_some_and(|s| s.starts_with("fns-") && s.ends_with(".out"))
                && entry.file_type().is_ok_and(|t| t.is_file())
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    let mut map = sessions()
        .lock()
        .map_err(|_| "Данные FNS недоступны".to_owned())?;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    map.insert(
        id,
        Session {
            root,
            app,
            ready: VecDeque::new(),
            selected: None,
            reminders: None,
            speech: None,
            browser_photo: None,
            glass: VecDeque::new(),
        },
    );
    Ok(id)
}

fn cache_export(root: &Path, id: u64, bytes: &[u8]) -> Result<(String, PathBuf), String> {
    let filename = format!("fns-{}-{id}.out", std::process::id());
    let path = root.join("android-export").join(&filename);
    let mut opts = OpenOptions::new();
    opts.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts
        .open(&path)
        .map_err(|e| format!("Не удалось открыть экспорт: {e}"))?;
    if let Err(e) = file.write_all(bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(format!("Не удалось подготовить экспорт: {e}"));
    }
    Ok((filename, path))
}

fn action(session: &mut Session, next: Action) -> Option<Value> {
    Some(match next {
        Action::None | Action::Top(_) | Action::Opacity(_) => return None,
        Action::Eval(script) => json!({"kind":"script","script":script}),
        Action::Close => json!({"kind":"close"}),
        Action::CancelClose => json!({"kind":"cancelClose"}),
        Action::OpenFontCatalog => json!({"kind":"fontCatalog"}),
        Action::ListSystemFonts { id } => {
            session.app.platform_result(id, Ok(json!([])));
            return None;
        }
        Action::OpenBrowser => json!({"kind":"openBrowser"}),
        Action::Glass {
            id,
            enabled,
            blur,
            desktop,
        } => {
            if session.glass.len() == 32
                && let Some((old, _)) = session.glass.pop_front()
            {
                session
                    .app
                    .platform_result(old, Err("Настройка окна устарела.".into()));
            }
            // A Windows-only request must turn an existing wallpaper off,
            // not expose a live Android wallpaper as an implicit fallback.
            session.glass.push_back((id, desktop));
            let (enabled, blur) = if desktop { (false, 0) } else { (enabled, blur) };
            json!({"kind":"glass","id":id,"enabled":enabled,"blur":blur})
        }
        Action::ReadBrowserPhoto { id } => {
            if let Some(old) = session.browser_photo.replace(id) {
                session.app.platform_result(old, Ok(Value::Null));
            }
            json!({"kind":"readBrowserPhoto","id":id})
        }
        Action::OpenCreatorTwitch => json!({"kind":"creatorTwitch"}),
        Action::OpenExactAlarmSettings => json!({"kind":"exactAlarmSettings"}),
        Action::Autostart { id, change } => {
            let _ = change;
            session
                .app
                .platform_result(id, Ok(json!({"supported":false,"enabled":false})));
            return None;
        }
        Action::Speak { id, text, locale } => {
            if let Some(old) = session.speech.replace(id) {
                session.app.platform_result(old, Ok(json!(false)));
            }
            json!({"kind":"speak","id":id,"text":text,"locale":locale})
        }
        Action::Reminders { id, alarms } => {
            if let Some(old) = session.reminders.replace(id) {
                session
                    .app
                    .reminders_result(old, Ok(json!({"available":false,"exact":false})));
            }
            json!({"kind":"reminders","id":id,"alarms":alarms})
        }
        Action::Export { id, name, bytes } => {
            if session.selected.is_some() {
                session.app.external_export_result(
                    id,
                    Err("Дождись завершения текущего экспорта.".to_owned()),
                );
                return None;
            }
            match cache_export(&session.root, id, &bytes) {
                Ok((file, path)) => {
                    session.selected = Some((id, path));
                    json!({"kind":"export","id":id,"name":name,"file":file})
                }
                Err(error) => {
                    session.app.external_export_result(id, Err(error));
                    return None;
                }
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeOpen(
    mut env: JNIEnv,
    _class: JClass,
    root: JByteArray,
) -> jlong {
    let result = valid_bytes(&env, root, 8192)
        .ok_or("Некорректная папка FNS".into())
        .and_then(|p| open_session(PathBuf::from(p)));
    match result {
        Ok(id) => id,
        Err(message) => {
            let _ = env.throw_new("java/io/IOException", message);
            0
        }
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeReceive(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    input: JByteArray,
) {
    let Some(text) = valid_bytes(&env, input, 130 * 1024 * 1024) else {
        return;
    };
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
    {
        if s.ready.len() >= 16 {
            return;
        }
        let action = s.app.receive(&text);
        if !matches!(action, Action::None | Action::Top(_) | Action::Opacity(_)) {
            s.ready.push_back(action);
        }
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativePoll(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jbyteArray {
    let response = if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
    {
        let act = s.ready.pop_front();
        let reply = s.app.next_reply();
        if let Some(r) = reply {
            s.ready.push_back(Action::Eval(r));
        }
        let extra = s.app.next_action();
        if let Some(x) = extra {
            s.ready.push_back(x);
        }
        act.or_else(|| s.ready.pop_front())
            .and_then(|act| action(s, act))
    } else {
        None
    };
    if let Some(data) = response
        && let Ok(json) = serde_json::to_vec(&data)
        && let Ok(result) = env.byte_array_from_slice(&json)
    {
        return result.into_raw();
    }
    null_mut()
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeCompleteExport(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jlong,
    error: JByteArray,
    saved: jboolean,
) {
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
        && s.selected
            .as_ref()
            .is_some_and(|(selected, _)| Some(*selected) == u64::try_from(id).ok())
        && let Some((selected, path)) = s.selected.take()
    {
        let _ = fs::remove_file(path);
        let result = valid_bytes(&env, error, 4096).map_or(Ok(saved != 0), Err);
        s.app.external_export_result(selected, result);
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeCompleteReminders(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jlong,
    result: JByteArray,
) {
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
        && s.reminders
            .is_some_and(|selected| Some(selected) == u64::try_from(id).ok())
    {
        s.reminders = None;
        let result = valid_bytes(&env, result, 8192)
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .ok_or_else(|| "Состояние напоминаний недоступно.".into());
        s.app.reminders_result(id as u64, result);
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeRelease(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    // Drop the session (and join its storage worker) outside the mutex.
    let old = sessions()
        .lock()
        .ok()
        .and_then(|mut lock| lock.remove(&handle));
    drop(old);
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeCompleteSpeech(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jlong,
    spoken: jboolean,
) {
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
        && s.speech
            .is_some_and(|latest| Some(latest) == u64::try_from(id).ok())
    {
        s.speech = None;
        s.app
            .platform_result(id as u64, Ok(Value::Bool(spoken != 0)));
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeCompleteGlass(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jlong,
    supported: jboolean,
    enabled: jboolean,
    blur: jboolean,
) {
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
        && let Ok(id) = u64::try_from(id)
        && let Some(index) = s.glass.iter().position(|&(i, _)| i == id)
        && let Some((_, desktop)) = s.glass.remove(index)
    {
        if desktop {
            s.app.platform_result(
                id,
                Ok(json!({
                    "supported":false,"enabled":false,"blur":false,"desktop":false
                })),
            );
            return;
        }
        let supported = supported != 0;
        s.app.platform_result(
            id,
            Ok(json!({
                "supported": supported,
                "enabled": supported && enabled != 0,
                "blur": supported && blur != 0,
            })),
        );
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_org_fnsvault_fns_JniSession_nativeCompleteBrowserPhoto(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jlong,
    data: JByteArray,
) {
    if let Ok(mut map) = sessions().lock()
        && let Some(s) = map.get_mut(&handle)
        && s.browser_photo
            .is_some_and(|latest| Some(latest) == u64::try_from(id).ok())
    {
        s.browser_photo = None;
        let photo = valid_bytes(&env, data, 512 * 1024)
            .filter(|data| data.starts_with("data:image/jpeg;base64,"))
            .map_or(Value::Null, Value::String);
        s.app.platform_result(id as u64, Ok(photo));
    }
}
