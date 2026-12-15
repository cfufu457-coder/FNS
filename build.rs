use std::{env, path::PathBuf, process::Command};

fn main() {
    // All non-Windows native dependencies are declared in the corresponding modules.
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    assert_eq!(
        env::var("CARGO_CFG_TARGET_ARCH").unwrap(),
        "x86_64",
        "This FNS package supports Windows x64 only"
    );
    for path in [
        "assets/windows/FNS.rc",
        "assets/windows/FNS.ico",
        "assets/windows/FNS.manifest",
        "licenses/Microsoft-WebView2-LICENSE.txt",
        "licenses/Microsoft-WebView2-NOTICE.txt",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    println!("cargo:rerun-if-env-changed=WINDRES");
    println!("cargo:rerun-if-env-changed=RC");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let msvc = env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    let resource = out.join(if msvc { "fns.res" } else { "fns-resource.o" });
    let rc = "assets/windows/FNS.rc";
    let compiled = if msvc && cfg!(windows) {
        let compiler = env::var_os("RC").unwrap_or_else(|| "rc.exe".into());
        Command::new(compiler)
            .args(["/nologo", "/fo"])
            .arg(&resource)
            .arg(rc)
            .status()
            .expect("Install the Windows SDK and use a Developer Command Prompt with rc.exe")
    } else {
        let tool = if cfg!(windows) {
            "windres"
        } else {
            "x86_64-w64-mingw32-windres"
        };
        let compiler = env::var_os("WINDRES").unwrap_or_else(|| tool.into());
        Command::new(compiler)
            .args(["-i", rc, "-O", if msvc { "res" } else { "coff" }, "-o"])
            .arg(&resource)
            .status()
            .expect("Install the x64 MinGW-w64 resource compiler or set WINDRES")
    };
    assert!(compiled.success(), "Building the FNS resources failed");
    if msvc {
        // Our RC file already embeds a dpi-aware, non-elevating application manifest.
        println!("cargo:rustc-link-arg-bins=/MANIFEST:NO");
    } else {
        println!("cargo:rustc-link-arg-bins=-Wl,--no-insert-timestamp");
    }
    println!("cargo:rustc-link-arg-bins={}", resource.display());
}
