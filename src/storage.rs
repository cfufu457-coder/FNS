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

fn regular(path: &Path) -> Result<bool, String> {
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
            Ok(true)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

// Temporary files are in the same directory: rename cannot cross filesystems.
// create_new avoids truncating user data after a crash or file name collision.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    regular(path)?;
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
    let result = (|| -> io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(temp);
        return Err(format!("Не удалось сохранить {}: {e}", path.display()));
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

fn same_file(path: &Path, expected: &[u8]) -> io::Result<bool> {
    let mut file = File::open(path)?;
    if file.metadata()?.len() != expected.len() as u64 {
        return Ok(false);
    }
    let mut block = [0; 32 * 1024];
    for part in expected.chunks(block.len()) {
        file.read_exact(&mut block[..part.len()])?;
        if block[..part.len()] != *part {
            return Ok(false);
        }
    }
    Ok(file.read(&mut block[..1])? == 0)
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
        let lock = file_options()
            .read(true)
            .create(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|e| format!("{}: {e}", lock_path.display()))?;
        lock.try_lock().map_err(|e| match e {
            fs::TryLockError::WouldBlock => {
                "FNS уже открыт. Используй запущенное окно.".to_string()
            }
            fs::TryLockError::Error(err) => format!("Нельзя заблокировать хранилище FNS: {err}"),
        })?;
        Ok(Self {
            root: root.into(),
            _lock: lock,
            baseline: Baseline::Unread,
        })
    }

    pub fn load(&mut self) -> Result<Option<Value>, String> {
        self.baseline = Baseline::Unread;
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
        let changed = "Файл изменился вне FNS. Запись остановлена, чтобы не потерять правки.";
        match &self.baseline {
            Baseline::Unread => return Err("Сначала загрузи данные FNS".into()),
            Baseline::Empty => {
                if regular(&path)? || regular(&prev)? {
                    return Err(changed.into());
                }
            }
            Baseline::Saved(old) => {
                if !regular(&path)? || !same_file(&path, old).map_err(|e| e.to_string())? {
                    return Err(changed.into());
                }
                if old == &bytes {
                    return Ok(());
                }
                // Refuse to replace a working snapshot if the backup cannot be made.
                write_atomic(&prev, old)?;
            }
        }
        write_atomic(&path, &bytes)?;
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
