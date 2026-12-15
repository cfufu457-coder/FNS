//! Explicit opt-in for the current desktop user only. Never called by import,
//! app startup or updates with a mutation. Each backend manages one FNS entry.
use serde_json::{Value, json};
use std::path::Path;

pub(crate) fn request(change: Option<bool>) -> Result<Value, String> {
    let path = std::env::current_exe().map_err(|e| e.to_string())?;
    platform::registration(&path, change)
}

fn status(enabled: bool, moved: bool) -> Value {
    // Registration is an OS request, not a way around Startup Apps, profile
    // policy, supported desktop environments or a later user disable.
    json!({"supported":true,"enabled":enabled,"moved":moved})
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::{
        env, fs,
        io::{self, Read, Write},
        os::unix::fs::OpenOptionsExt,
        path::PathBuf,
        sync::atomic::{AtomicU64, Ordering},
    };

    const FILE: &str = "org.fnsvault.fns.desktop";
    const OWNER: &str = "X-FNS-Managed=org.fnsvault.fns";

    fn exec_arg(path: &Path) -> Result<String, String> {
        let path = path
            .to_str()
            .filter(|s| !s.is_empty() && !s.chars().any(char::is_control))
            .ok_or("Недопустимый путь к FNS.")?;
        let mut result = String::from('"');
        for c in path.chars() {
            match c {
                '\\' => result.push_str(r"\\\\"),
                '"' | '$' | '\u{0060}' => {
                    result.push_str(r"\\");
                    result.push(c);
                }
                '%' => return Err(
                    "Автозапуск Linux не поддерживает знак % в пути. Перемести файл FNS в другую папку.".into(),
                ),
                _ => result.push(c),
            }
        }
        result.push('"');
        Ok(result)
    }

    fn document(path: &Path) -> Result<String, String> {
        let exec = exec_arg(path)?;
        Ok(format!(
            "[Desktop Entry]\nType=Application\nName=FNS\nExec={exec} --fns-autostart\n\
                    Terminal=false\n{OWNER}\n"
        ))
    }

    fn xdg_root() -> Result<PathBuf, String> {
        let abs = |k| {
            env::var_os(k)
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
        };
        abs("XDG_CONFIG_HOME")
            .or_else(|| abs("HOME").map(|p| p.join(".config")))
            .ok_or_else(|| "Папка пользовательских настроек Linux недоступна.".into())
    }

    fn read(path: &Path) -> Result<Option<String>, String> {
        match fs::symlink_metadata(path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
            Ok(m) if !m.file_type().is_file() || m.len() > 32768 => {
                Err("Этот пункт автозапуска не принадлежит FNS.".into())
            }
            Ok(_) => {
                let mut s = String::new();
                fs::File::open(path)
                    .map_err(|e| e.to_string())?
                    .take(32769)
                    .read_to_string(&mut s)
                    .map_err(|e| e.to_string())?;
                if !s.lines().any(|line| line == OWNER) {
                    return Err("Этот пункт автозапуска не принадлежит FNS.".into());
                }
                Ok(Some(s))
            }
        }
    }

    fn write(target: &Path, contents: &str) -> io::Result<()> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let seq = NEXT.fetch_add(1, Ordering::Relaxed);
        let path =
            target.with_file_name(format!(".fns-autostart-{}-{seq}.tmp", std::process::id()));
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)?;
        let result = (|| {
            file.write_all(contents.as_bytes())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&path, target)
        })();
        if result.is_err() {
            let _ = fs::remove_file(path);
        }
        result
    }

    fn in_dir(root: &Path, image: &Path, change: Option<bool>) -> Result<Value, String> {
        let dir = root.join("autostart");
        let target = dir.join(FILE);
        let previous = read(&target)?;
        match change {
            Some(true) => {
                let contents = document(image)?;
                fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                if !fs::symlink_metadata(&dir)
                    .map_err(|e| e.to_string())?
                    .file_type()
                    .is_dir()
                {
                    return Err(
                        "Папка автозапуска перенаправлена. Измени её через настройки Linux.".into(),
                    );
                }
                if previous.as_deref() != Some(&contents) {
                    write(&target, &contents).map_err(|e| e.to_string())?;
                }
                if read(&target)?.as_deref() != Some(&contents) {
                    return Err("Не удалось подтвердить автозапуск FNS.".into());
                }
                Ok(status(true, false))
            }
            Some(false) => {
                if previous.is_some() {
                    if !fs::symlink_metadata(&dir)
                        .map_err(|e| e.to_string())?
                        .file_type()
                        .is_dir()
                    {
                        return Err(
                            "Папка автозапуска перенаправлена. Измени её через настройки Linux."
                                .into(),
                        );
                    }
                    fs::remove_file(&target).map_err(|e| e.to_string())?;
                }
                if read(&target)?.is_some() {
                    return Err("Запись автозапуска FNS осталась.".into());
                }
                Ok(status(false, false))
            }
            None => {
                // Some desktop environments persist explicit disable markers.
                let enabled = previous.as_deref().is_some_and(|s| {
                    !s.lines().any(|line| {
                        line.eq_ignore_ascii_case("Hidden=true")
                            || line.eq_ignore_ascii_case("X-GNOME-Autostart-enabled=false")
                    })
                });
                let moved = enabled && document(image).as_deref().ok() != previous.as_deref();
                Ok(status(enabled, moved))
            }
        }
    }

    pub(super) fn registration(image: &Path, change: Option<bool>) -> Result<Value, String> {
        in_dir(&xdg_root()?, image, change)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn round_trip_only_managed_entry_and_no_default_write() {
            let root = env::temp_dir().join(format!(
                "fns-autostart-test-{}-{}",
                std::process::id(),
                std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos(),
            ));
            fs::create_dir(&root).unwrap();
            let exe = Path::new(r#"/tmp/Portable FNS $ things " α.exe"#);
            let dir = root.join("autostart");
            let file = dir.join(FILE);
            assert_eq!(in_dir(&root, exe, None).unwrap()["enabled"], false);
            assert!(!dir.exists());
            assert_eq!(in_dir(&root, exe, Some(true)).unwrap()["enabled"], true);
            let out = fs::read_to_string(&file).unwrap();
            assert!(
                out.contains(r#"Exec="/tmp/Portable FNS \\$ things \\" α.exe" --fns-autostart"#)
            );
            assert_eq!(in_dir(&root, exe, None).unwrap()["moved"], false);
            assert_eq!(
                in_dir(&root, Path::new("/else/FNS"), None).unwrap()["moved"],
                true
            );
            fs::write(&file, format!("{out}Hidden=true\n")).unwrap();
            assert_eq!(in_dir(&root, exe, None).unwrap()["enabled"], false);
            let unsupported = Path::new("/tmp/100%/FNS");
            assert!(in_dir(&root, unsupported, Some(true)).is_err());
            assert_eq!(
                in_dir(&root, unsupported, Some(false)).unwrap()["enabled"],
                false
            );
            assert!(!file.exists());
            fs::write(&file, b"[Desktop Entry]\nName=Other\n").unwrap();
            assert!(in_dir(&root, exe, Some(false)).is_err());
            assert!(in_dir(&root, exe, Some(true)).is_err());
            fs::remove_file(&file).unwrap();
            std::os::unix::fs::symlink("/var/tmp", &file).unwrap();
            assert!(in_dir(&root, exe, Some(true)).is_err());
            fs::remove_dir_all(&root).unwrap();
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::os::windows::ffi::OsStrExt;
    use windows::{
        Win32::{
            Foundation::{ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR},
            System::Registry::*,
        },
        core::{PCWSTR, w},
    };

    const KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const NAME: PCWSTR = w!("FNSDesktop");
    const SUFFIX: &str = "\" --fns-autostart";

    struct OwnedKey(HKEY);
    impl Drop for OwnedKey {
        fn drop(&mut self) {
            unsafe {
                let _ = RegCloseKey(self.0);
            }
        }
    }

    fn missing(value: WIN32_ERROR) -> bool {
        value == ERROR_FILE_NOT_FOUND || value == ERROR_PATH_NOT_FOUND
    }

    fn command(image: &Path) -> Result<Vec<u16>, String> {
        let result: Vec<_> = std::iter::once(b'"' as u16)
            .chain(image.as_os_str().encode_wide())
            .chain(SUFFIX.encode_utf16())
            .chain(std::iter::once(0))
            .collect();
        if !image.is_absolute()
            || result.len() > 261
            || image
                .as_os_str()
                .encode_wide()
                .any(|c| matches!(c, 0 | 10 | 13 | 34))
        {
            return Err(
                "Слишком длинный или недопустимый путь к FNS. Перемести EXE в другую папку.".into(),
            );
        }
        Ok(result)
    }

    fn read() -> Result<Option<Vec<u16>>, String> {
        let mut words = [0u16; 512];
        let mut bytes = size_of_val(&words) as u32;
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                KEY,
                NAME,
                RRF_RT_REG_SZ,
                None,
                Some(words.as_mut_ptr().cast()),
                Some(&mut bytes),
            )
        };
        if missing(result) {
            return Ok(None);
        }
        if result != ERROR_SUCCESS {
            return Err(format!("Не удалось прочитать автозапуск FNS: {}", result.0));
        }
        let length = bytes as usize / 2;
        if let Some(value) = words.get(..length)
            && value.last() == Some(&0)
            && !value[..length - 1].contains(&0)
        {
            let s = String::from_utf16_lossy(&value[..length - 1]);
            if s.starts_with('"') && s.ends_with(SUFFIX) {
                return Ok(Some(value.to_vec()));
            }
        }
        Err("Существующая запись автозапуска не принадлежит FNS.".into())
    }

    pub(super) fn registration(image: &Path, change: Option<bool>) -> Result<Value, String> {
        let previous = read()?;
        match change {
            None => Ok(status(
                previous.is_some(),
                previous.is_some() && command(image).ok().as_ref() != previous.as_ref(),
            )),
            Some(true) => {
                let current = command(image)?;
                let mut handle = HKEY::default();
                let result = unsafe {
                    RegCreateKeyExW(
                        HKEY_CURRENT_USER,
                        KEY,
                        None,
                        PCWSTR::null(),
                        REG_OPTION_NON_VOLATILE,
                        KEY_SET_VALUE,
                        None,
                        &mut handle,
                        None,
                    )
                };
                if result != ERROR_SUCCESS {
                    return Err(format!("Не удалось открыть автозапуск FNS: {}", result.0));
                }
                let handle = OwnedKey(handle);
                let bytes: Vec<_> = current.iter().flat_map(|w| w.to_le_bytes()).collect();
                let result = unsafe { RegSetValueExW(handle.0, NAME, None, REG_SZ, Some(&bytes)) };
                if result != ERROR_SUCCESS || read()? != Some(current) {
                    return Err(format!(
                        "Не удалось подтвердить автозапуск FNS: {}",
                        result.0
                    ));
                }
                Ok(status(true, false))
            }
            Some(false) if previous.is_none() => Ok(status(false, false)),
            Some(false) => {
                let mut handle = HKEY::default();
                let result = unsafe {
                    RegOpenKeyExW(HKEY_CURRENT_USER, KEY, None, KEY_SET_VALUE, &mut handle)
                };
                if missing(result) {
                    return Ok(status(false, false));
                }
                if result != ERROR_SUCCESS {
                    return Err(format!("Не удалось открыть автозапуск FNS: {}", result.0));
                }
                let handle = OwnedKey(handle);
                let result = unsafe { RegDeleteValueW(handle.0, NAME) };
                if (result != ERROR_SUCCESS && !missing(result)) || read()?.is_some() {
                    return Err(format!(
                        "Не удалось подтвердить отключение автозапуска FNS: {}",
                        result.0
                    ));
                }
                Ok(status(false, false))
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn registry_command_is_quoted_without_shell() {
            let value = command(Path::new(r"C:\Мои файлы\FNS.exe")).unwrap();
            assert_eq!(
                String::from_utf16(&value).unwrap(),
                "\"C:\\Мои файлы\\FNS.exe\" --fns-autostart\0"
            );
            assert!(command(Path::new("not.absolute")).is_err());
        }
    }
}
