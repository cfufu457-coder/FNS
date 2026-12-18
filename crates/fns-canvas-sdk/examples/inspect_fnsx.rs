#![forbid(unsafe_code)]

use fns_canvas_sdk::package::{MAX_ARCHIVE_BYTES, inspect_package};
use fns_canvas_sdk::signature::SignatureStatus;
use serde_json::json;
use std::io::Read;
use std::path::PathBuf;

const USAGE: &str =
    "usage: inspect_fnsx <package.fnsx> [--trusted-key <64 hexadecimal characters>]";

fn read_key(arg: &std::ffi::OsStr) -> Result<[u8; 32], String> {
    let hex = arg
        .to_str()
        .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or("expected a 32-byte public key in hexadecimal")?;
    let mut key = [0; 32];
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).map_err(|_| "invalid public key")?;
    }
    Ok(key)
}

fn run() -> Result<(), String> {
    let mut args = std::env::args_os().skip(1);
    let path = PathBuf::from(args.next().ok_or(USAGE)?);
    let trusted_keys = match args.next() {
        None => Vec::new(),
        Some(flag) if flag == "--trusted-key" => {
            let key = read_key(&args.next().ok_or(USAGE)?)?;
            if args.next().is_some() {
                return Err(USAGE.into());
            }
            vec![key]
        }
        Some(_) => return Err(USAGE.into()),
    };
    let metadata = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_ARCHIVE_BYTES as u64 {
        return Err("expected a regular FNSX file of at most 16 MiB".into());
    }
    let file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(MAX_ARCHIVE_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    let report = inspect_package(&bytes, &trusted_keys)?;
    let m = report.manifest();
    let signature = match report.signature_status() {
        SignatureStatus::Unsigned => json!({"status": "unsigned"}),
        SignatureStatus::Verified { public_key } => {
            json!({"status": "verified", "public_key": hex(public_key)})
        }
    };
    let output = json!({
        "id": m.id,
        "version": m.version.to_string(),
        "min_fns_version": m.min_fns_version.to_string(),
        "author": m.author,
        "signature": signature,
        "permissions_requested": m.permissions,
        "allowed_domains_requested": m.allowed_domains,
        "sha256": hex(&report.archive_sha256()),
        "files": m.files,
        "run_permission_granted": false,
    });
    println!(
        "{}",
        serde_json::to_string_pretty(&output).map_err(|e| e.to_string())?
    );
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Inspection rejected: {error}");
            std::process::ExitCode::FAILURE
        }
    }
}
