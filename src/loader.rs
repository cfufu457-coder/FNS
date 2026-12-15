//! A single executable for the user. WebView2 Runtime is an OS prerequisite;
//! the small, architecture-specific Microsoft loader is not the Runtime.
use std::{os::windows::ffi::OsStrExt, path::Path};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler as Created;
use windows::{
    Win32::Foundation::E_INVALIDARG,
    core::{Error, PCWSTR, Result},
};

fn wide(path: &Path) -> Result<Vec<u16>> {
    let mut buffer: Vec<_> = path.as_os_str().encode_wide().collect();
    if !path.is_absolute() || buffer.contains(&0) {
        return Err(Error::from_hresult(E_INVALIDARG));
    }
    buffer.push(0);
    Ok(buffer)
}

/// Call on the FNS UI thread after COM apartment initialization.
pub fn create_environment(profile: &Path, handler: &Created) -> Result<()> {
    create_environment_with_loader(profile, profile, handler)
}

/// Standalone private browsers keep the immutable loader outside their
/// temporary profile: the process can release profile files while the DLL
/// itself remains mapped until the child process exits.
pub fn create_environment_with_loader(
    profile: &Path,
    _loader_dir: &Path,
    handler: &Created,
) -> Result<()> {
    let folder = wide(profile)?;
    #[cfg(target_env = "msvc")]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::CreateCoreWebView2EnvironmentWithOptions;
        // The MSVC build of webview2-com statically links the Microsoft loader.
        unsafe {
            CreateCoreWebView2EnvironmentWithOptions(
                PCWSTR::null(),
                PCWSTR(folder.as_ptr()),
                None,
                handler,
            )
        }
    }
    #[cfg(not(target_env = "msvc"))]
    {
        use windows::core::Interface;
        let function = gnu::entry_point(_loader_dir)?;
        // The Windows ABI borrows the UTF-16 strings and the handler. WebView2
        // takes its own reference to the handler during asynchronous creation.
        unsafe {
            function(
                PCWSTR::null(),
                PCWSTR(folder.as_ptr()),
                std::ptr::null_mut(),
                handler.as_raw(),
            )
            .ok()
        }
    }
}

#[cfg(not(target_env = "msvc"))]
mod gnu {
    use super::*;
    use std::{
        ffi::c_void,
        fs::{self, File, OpenOptions},
        io::{self, Read, Write},
        os::windows::fs::{MetadataExt, OpenOptionsExt},
        sync::OnceLock,
    };
    use windows::{
        Win32::System::LibraryLoader::{
            GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
        },
        core::{HRESULT, s},
    };

    // This is the unmodified x64 WebView2 SDK helper. See licenses/Microsoft-WebView2-SOURCE.txt.
    const LOADER: &[u8] = include_bytes!("../assets/windows/WebView2Loader.dll");
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_SHARE_READ: u32 = 1;

    pub(super) type CreateFn =
        unsafe extern "system" fn(PCWSTR, PCWSTR, *mut c_void, *mut c_void) -> HRESULT;

    fn verified(path: &Path) -> io::Result<Option<File>> {
        // Open the file itself, not a symlink. Hold a read-only sharing lock
        // across the byte comparison AND LoadLibraryExW; never run unchecked bytes.
        let mut file = match OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
        {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let metadata = file.metadata()?;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 || !metadata.is_file() {
            return Err(io::Error::from(io::ErrorKind::PermissionDenied));
        }
        if metadata.len() != LOADER.len() as u64 {
            return Ok(None);
        }
        let mut buf = vec![0; LOADER.len()];
        file.read_exact(&mut buf)?;
        Ok((buf == LOADER).then_some(file))
    }

    fn provision(path: &Path) -> io::Result<File> {
        if let Some(guard) = verified(path)? {
            return Ok(guard);
        }
        // Keep this write separate from the user's workspace and from the EXE
        // directory. A crash before rename never publishes a partial DLL.
        let pending = path.with_extension(format!("{}.pending", std::process::id()));
        let mut temp = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending)?;
        let result = (|| {
            temp.write_all(LOADER)?;
            temp.sync_all()?;
            drop(temp);
            fs::rename(&pending, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&pending);
        }
        if let Some(guard) = verified(path)? {
            return Ok(guard);
        }
        result?;
        Err(io::Error::from(io::ErrorKind::InvalidData))
    }

    pub(super) fn entry_point(profile: &Path) -> Result<CreateFn> {
        static FUNCTION: OnceLock<CreateFn> = OnceLock::new();
        if let Some(f) = FUNCTION.get() {
            return Ok(*f);
        }
        let dir = profile.join("fns-sdk-1.0.3800.47-x64");
        fs::create_dir_all(&dir)?;
        let path = dir.join("WebView2Loader.dll");
        let _guard = provision(&path)?;
        let name = wide(&path)?;
        // Absolute path only; resolve dependencies from System32, never CWD.
        // Keep the module loaded for all future asynchronous WebView2 callbacks.
        let module =
            unsafe { LoadLibraryExW(PCWSTR(name.as_ptr()), None, LOAD_LIBRARY_SEARCH_SYSTEM32)? };
        let raw = unsafe { GetProcAddress(module, s!("CreateCoreWebView2EnvironmentWithOptions")) }
            .ok_or_else(Error::from_thread)?;
        // Exact SDK export signature (see webview2-com-sys 0.39.1, bindings.rs).
        let function: CreateFn = unsafe { std::mem::transmute(raw) };
        Ok(*FUNCTION.get_or_init(|| function))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_loader_repairs_corruption_and_refuses_replacement_during_read() {
            let dir = std::env::temp_dir().join(format!(
                "fns-loader-{}-{}",
                std::process::id(),
                std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
            ));
            fs::create_dir(&dir).unwrap();
            let dll = dir.join("WebView2Loader.dll");
            let lock = provision(&dll).unwrap();
            assert_eq!(fs::read(&dll).unwrap().as_slice(), LOADER);
            assert!(OpenOptions::new().write(true).open(&dll).is_err());
            drop(lock);
            let mut mutated = LOADER.to_vec();
            mutated[0] ^= 1;
            fs::write(&dll, mutated).unwrap();
            assert!(verified(&dll).unwrap().is_none());
            drop(provision(&dll).unwrap());
            assert_eq!(fs::read(&dll).unwrap().as_slice(), LOADER);
            fs::remove_file(dll).unwrap();
            fs::remove_dir(dir).unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_absolute_wide_paths_are_accepted() {
        assert!(wide(Path::new("relative/path")).is_err());
        assert!(wide(Path::new("C:\\invalid\0suffix")).is_err());
        let profile = r"C:\Users\Пользователь\Заметки の 📁";
        let result = wide(Path::new(profile)).unwrap();
        assert_eq!(String::from_utf16(&result).unwrap(), format!("{profile}\0"));
    }
}
