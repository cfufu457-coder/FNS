#![cfg(feature = "package-inspection")]

use ed25519_dalek::{Signer, SigningKey};
use fns_canvas_sdk::{
    Permission,
    manifest::PermissionGrants,
    package::inspect_package,
    signature::{SIGNING_DOMAIN, SignatureStatus},
};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write};
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

// Valid empty core WASM; tests never instantiate it or execute UI.
const WASM: &[u8] = b"\0asm\x01\0\0\0";
const UI: &[u8] = b"<!doctype html><title>Canvas fixture</title>";

fn manifest() -> Vec<u8> {
    serde_json::to_vec(&json!({
        "format_version": 1, "id": "org.example.canvas", "version": "1.0.0",
        "min_fns_version": "4.0.5", "author": "Integration fixture",
        "permissions": ["ports.raster_png"], "files": {
            "module.wasm": format!("{:x}", Sha256::digest(WASM)),
            "ui/index.html": format!("{:x}", Sha256::digest(UI))
        }
    }))
    .unwrap()
}

fn package(entries: &[(&str, &[u8])], compression: CompressionMethod) -> Vec<u8> {
    let mut w = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(compression);
    for &(path, bytes) in entries {
        w.start_file(path, options).unwrap();
        w.write_all(bytes).unwrap();
    }
    w.finish().unwrap().into_inner()
}

#[test]
fn signed_and_unsigned_packages_authenticate_but_never_self_grant() {
    let m = manifest();
    let signer = SigningKey::from_bytes(&[7; 32]); // fixture only, not a publisher key
    let pk = signer.verifying_key().to_bytes();
    let sig = signer
        .sign(&[SIGNING_DOMAIN, m.as_slice()].concat())
        .to_bytes();
    let envelope = [pk.as_slice(), sig.as_slice()].concat();
    for method in [CompressionMethod::Stored, CompressionMethod::Deflated] {
        let mut entries = vec![
            ("ui/index.html", UI),
            ("module.wasm", WASM),
            ("manifest.json", m.as_slice()),
        ];
        let unsigned = package(&entries, method);
        let x = inspect_package(&unsigned, &[]).unwrap();
        assert_eq!(x.signature_status(), &SignatureStatus::Unsigned);
        assert_eq!(
            x.archive_sha256(),
            <[u8; 32]>::from(Sha256::digest(&unsigned))
        );
        entries.push(("signature.sig", &envelope));
        let signed = package(&entries, method);
        assert!(inspect_package(&signed, &[]).is_err());
        let y = inspect_package(&signed, &[pk]).unwrap();
        assert_eq!(
            y.signature_status(),
            &SignatureStatus::Verified { public_key: pk }
        );
        assert_eq!(x.manifest(), y.manifest());
        assert_ne!(x.archive_sha256(), y.archive_sha256());
        assert!(!PermissionGrants::default().allows(Permission::PortsRasterPng));
        assert!(PermissionGrants::approved_subset(y.manifest(), [Permission::Network]).is_err());
    }
}

#[test]
fn ordinary_zip_edits_require_an_exact_inventory_and_new_hashes() {
    let m = manifest();
    let mut files = vec![("manifest.json", m.as_slice()), ("module.wasm", WASM)];
    assert!(inspect_package(&package(&files, CompressionMethod::Stored), &[]).is_err());
    files.push(("ui/index.html", b"<title>revised</title>"));
    assert!(inspect_package(&package(&files, CompressionMethod::Stored), &[]).is_err());
    files[2].1 = UI;
    files.push(("ui/style.css", b"body { color: blue }"));
    assert!(inspect_package(&package(&files, CompressionMethod::Stored), &[]).is_err());
}
