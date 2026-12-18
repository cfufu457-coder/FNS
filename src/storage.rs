//! Local JSON store, deliberately separate from Electron and PySide profiles.
//! A writer must own the OS lock AND successfully read its baseline before saving.
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

#[path = "migration.rs"]
mod migration;

pub const MAX_BYTES: usize = 64 * 1024 * 1024;
const DATA: &str = "workspace.json";
const PREVIOUS: &str = "workspace.prev.json";
const LOCK: &str = "workspace.lock";

pub struct Storage {
    root: PathBuf,
    _lock: File,
    baseline: Baseline,
}

enum Baseline {
    Unread,
    Empty,
    Saved(Vec<u8>),
}

fn file_options() -> OpenOptions {
    let mut o = OpenOptions::new();
    o.write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o
}

fn regular_metadata(path: &Path) -> Result<Option<fs::Metadata>, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if meta.file_attributes() & 0x400 != 0 {
                    return Err(format!("Недопустимая ссылка: {}", path.display()));
                }
            }
            if !meta.is_file() {
                return Err(format!("Ожидался обычный файл: {}", path.display()));
            }
            Ok(Some(meta))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn regular(path: &Path) -> Result<bool, String> {
    Ok(regular_metadata(path)?.is_some())
}

fn replaceable(path: &Path) -> Result<(), String> {
    // On Unix, a writable parent is enough for rename to bypass a read-only
    // file. Respect the user's setting for both workspaces and exports.
    if regular_metadata(path)?.is_some_and(|meta| meta.permissions().readonly()) {
        return Err(format!("Файл только для чтения: {}", path.display()));
    }
    Ok(())
}

// Temporary files are in the same directory: rename cannot cross filesystems.
// create_new avoids truncating user data after a crash or file name collision.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_atomic_if(path, bytes, || Ok(()))
}

fn write_atomic_if(
    path: &Path,
    bytes: &[u8],
    before_commit: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    replaceable(path)?;
    let parent = path.parent().ok_or("Нет папки назначения")?;
    let (temp, mut file) = (0..256)
        .find_map(|_| {
            let n = SERIAL.fetch_add(1, Ordering::Relaxed);
            let temp = parent.join(format!(".fns-{}-{n}.tmp", std::process::id()));
            match file_options().create_new(true).open(&temp) {
                Ok(f) => Some(Ok((temp, f))),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => None,
                Err(e) => Some(Err(format!("{}: {e}", parent.display()))),
            }
        })
        .ok_or("Не удалось создать временный файл")??;
    let failed = |e: io::Error| format!("Не удалось сохранить {}: {e}", path.display());
    let result = (|| -> Result<(), String> {
        file.write_all(bytes).map_err(failed)?;
        file.sync_all().map_err(failed)?;
        drop(file);
        replaceable(path)?;
        before_commit()?;
        fs::rename(&temp, path).map_err(failed)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(temp);
        return Err(e);
    }
    #[cfg(unix)]
    if let Ok(dir) = File::open(parent) {
        // Some filesystems reject directory fsync. The rename is already committed.
        let _ = dir.sync_all();
    }
    Ok(())
}

pub fn validate_export_workspace(value: &Value) -> Result<(), String> {
    migration::validate_portable_export(value)
}

pub fn validate_export_board(value: &Value) -> Result<(), String> {
    migration::validate_board_export(value)
}

/// Validate an isolated note using the same rules as a durable workspace.
/// Move its body for validation instead of cloning a potentially large image.
pub fn validate_export_note(value: &mut Value) -> Result<(), String> {
    let version = value["version"].as_u64();
    if value.as_object().is_none_or(|record| record.len() != 4)
        || value["app"].as_str() != Some("FNS")
        || value["format"].as_str() != Some("fns-note")
        || !matches!(version, Some(1 | 2))
        || !value["note"].is_object()
        || (version == Some(1) && migration::note_needs_slide_transfer(&value["note"]))
    {
        return Err("Не удалось подготовить заметку.".into());
    }
    let mut unit = serde_json::json!({
        "boards":[{"id":"portable-note","notes":[null],"links":[]}],
        "boardLinks":[]
    });
    unit["boards"][0]["notes"][0] = value["note"].take();
    let outcome = migration::validate(&unit);
    value["note"] = unit["boards"][0]["notes"][0].take();
    outcome
}

pub fn export(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Некорректное имя файла")?;
    if [DATA, PREVIOUS, LOCK]
        .iter()
        .any(|reserved| name.eq_ignore_ascii_case(reserved))
        || name.contains(':')
    {
        return Err("Выбери другое имя файла".into());
    }
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err("Недопустимый размер файла для экспорта".into());
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let office = |entry: &[u8]| {
        bytes.starts_with(b"PK\x03\x04") && bytes.windows(entry.len()).any(|w| w == entry)
    };
    let valid = match ext.as_str() {
        "json" => serde_json::from_slice::<Value>(bytes).is_ok_and(|v| v.is_object()),
        "pdf" => bytes.starts_with(b"%PDF-"),
        "docx" => office(b"word/document.xml"),
        "pptx" => office(b"ppt/presentation.xml"),
        "txt" | "md" => std::str::from_utf8(bytes).is_ok(),
        _ => false,
    };
    if !valid {
        return Err("Расширение файла должно соответствовать выбранному формату".into());
    }
    write_atomic(path, bytes)
}

fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    let file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    if len > MAX_BYTES as u64 {
        return Err("Размер данных превышает 64 МиБ".into());
    }
    // A preflight bound avoids reading huge or sparse files. The explicit
    // limit on Read still catches an external writer growing the file.
    let mut buf = Vec::with_capacity(len as usize + 1);
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("{}: {e}", path.display()))?;
    if buf.len() > MAX_BYTES {
        return Err("Размер данных превышает 64 МиБ".into());
    }
    Ok(buf)
}

#[cfg(unix)]
fn same_node(a: &fs::Metadata, b: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    a.dev() == b.dev() && a.ino() == b.ino()
}

fn same_file(path: &Path, expected: &[u8]) -> io::Result<bool> {
    let mut file = File::open(path)?;
    let opened = file.metadata()?;
    if opened.len() != expected.len() as u64 {
        return Ok(false);
    }
    let mut block = [0; 32 * 1024];
    for part in expected.chunks(block.len()) {
        file.read_exact(&mut block[..part.len()])?;
        if block[..part.len()] != *part {
            return Ok(false);
        }
    }
    if file.read(&mut block[..1])? != 0 {
        return Ok(false);
    }
    // A rename during the comparison can leave the open handle pointing
    // at a detached copy. Inspect the name again rather than trusting it.
    let latest = fs::symlink_metadata(path)?;
    #[cfg(unix)]
    if !same_node(&opened, &latest) {
        return Ok(false);
    }
    Ok(latest.is_file()
        && latest.len() == opened.len()
        && latest.modified().ok() == opened.modified().ok())
}

const BUSY: &str = "FNS уже открыт. Используй запущенное окно.";

fn lock_error(err: io::Error) -> String {
    format!("Нельзя заблокировать хранилище FNS: {err}")
}

#[cfg(not(target_os = "android"))]
fn try_lock_workspace(file: &File) -> Result<(), String> {
    file.try_lock().map_err(|err| match err {
        fs::TryLockError::WouldBlock => BUSY.to_string(),
        fs::TryLockError::Error(err) => lock_error(err),
    })
}

#[cfg(target_os = "android")]
fn try_lock_workspace(file: &File) -> Result<(), String> {
    use std::os::fd::AsRawFd;

    // Rust 1.89's std File::try_lock is unsupported on Android. Bionic
    // exposes flock; the exclusive lock is released when Storage drops
    // its File (or the app process dies). Never infer ownership from the
    // existence of workspace.lock, which is deliberately not deleted.
    loop {
        // SAFETY: file owns this valid fd for the duration of the call.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
            return Ok(());
        }
        let err = io::Error::last_os_error();
        match err.kind() {
            io::ErrorKind::Interrupted => continue,
            io::ErrorKind::WouldBlock => return Err(BUSY.to_string()),
            _ => return Err(lock_error(err)),
        }
    }
}

impl Storage {
    pub fn open(root: &Path) -> Result<Self, String> {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder
            .create(root)
            .map_err(|e| format!("{}: {e}", root.display()))?;
        let lock_path = root.join(LOCK);
        regular(&lock_path)?;
        let mut options = file_options();
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // Share reads and writes for try_lock, but not deletion/rename.
            options.share_mode(0x1 | 0x2);
        }
        let lock = options
            .read(true)
            .create(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|e| format!("{}: {e}", lock_path.display()))?;
        try_lock_workspace(&lock)?;
        Ok(Self {
            root: root.into(),
            _lock: lock,
            baseline: Baseline::Unread,
        })
    }

    pub fn load(&mut self) -> Result<Option<Value>, String> {
        self.baseline = Baseline::Unread;
        self.check_lock()?;
        let path = self.root.join(DATA);
        if !regular(&path)? {
            if regular(&self.root.join(PREVIOUS))? {
                return Err(format!(
                    "Не найден {DATA}. Закрой FNS и восстанови копию {PREVIOUS} в {}.",
                    self.root.display()
                ));
            }
            self.baseline = Baseline::Empty;
            return Ok(None);
        }
        let bytes = read_file(&path)?;
        let data = serde_json::from_slice::<Value>(&bytes)
            .map_err(|e| e.to_string())
            .and_then(|v| { migration::validate(&v)?; Ok(v) })
            .map_err(|e| format!(
                "Не удалось открыть {}: {e}. Запись остановлена. Проверь резервную копию {PREVIOUS}.",
                path.display()
            ))?;
        self.baseline = Baseline::Saved(bytes);
        Ok(Some(data))
    }

    fn check_lock(&self) -> Result<(), String> {
        #[cfg(unix)]
        {
            let held = self._lock.metadata().map_err(|e| e.to_string())?;
            if !regular_metadata(&self.root.join(LOCK))?.is_some_and(|m| same_node(&m, &held)) {
                return Err(
                    "Блокировка папки FNS потеряна. Экспортируй изменения и перезапусти FNS."
                        .into(),
                );
            }
        }
        Ok(())
    }

    fn verify_baseline(&self) -> Result<(), String> {
        let path = self.root.join(DATA);
        let unchanged = match &self.baseline {
            Baseline::Unread => return Err("Сначала загрузи данные FNS".into()),
            Baseline::Empty => !regular(&path)? && !regular(&self.root.join(PREVIOUS))?,
            Baseline::Saved(old) => {
                regular(&path)? && same_file(&path, old).map_err(|e| e.to_string())?
            }
        };
        if !unchanged {
            return Err(
                "Файл изменился вне FNS. Запись остановлена, чтобы не потерять правки.".into(),
            );
        }
        self.check_lock()
    }

    pub fn save(&mut self, data: Value) -> Result<(), String> {
        migration::validate(&data)?;
        let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
        if bytes.len() > MAX_BYTES {
            return Err(
                "Размер данных превышает 64 МиБ. Экспортируй большие доски отдельно.".into(),
            );
        }
        let path = self.root.join(DATA);
        let prev = self.root.join(PREVIOUS);
        self.verify_baseline()?;
        if let Baseline::Saved(old) = &self.baseline {
            if old == &bytes {
                return Ok(());
            }
            replaceable(&path)?;
            // Refuse to replace a working snapshot if the backup cannot be made.
            write_atomic(&prev, old)?;
        }
        // A sync client can replace the primary while either temporary file
        // is being written or flushed. Recheck as late as possible. Rename
        // is atomic, not CAS: non-cooperating writers can still race the
        // last check. FNS instances serialize via the OS lock above.
        write_atomic_if(&path, &bytes, || self.verify_baseline())?;
        self.baseline = Baseline::Saved(bytes);
        Ok(())
    }

    /// The caller sanitizes rich HTML for its renderer before displaying or
    /// persisting the result. Import never writes to the filesystem.
    pub fn import(
        &self,
        current: Value,
        incoming: Value,
        name: String,
        x: f64,
        y: f64,
    ) -> Result<Value, String> {
        migration::merge(current, incoming, name, x, y)
    }
}

#[cfg(test)]
#[path = "storage_tests.rs"]
mod tests;
