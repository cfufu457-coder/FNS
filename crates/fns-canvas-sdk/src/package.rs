//! Offline inspection only. No path is extracted and no payload is instantiated.
//! FNSX v1 is a bounded, single-disk ZIP32 profile. Both names and physical
//! records are checked before decompression; there must be exactly one reading
//! of the archive and exactly one entry per declared payload.
use crate::manifest::{MAX_MANIFEST_BYTES, PluginManifest, validate_payload_path};
use crate::signature::{SignatureStatus, verify_signature};
use flate2::{Decompress, FlushDecompress, Status};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_ARCHIVE_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_TOTAL_FILE_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_ENTRIES: usize = 128;

/// A report about these exact bytes, not a runtime capability or approval.
/// A verified key must also be authorized for the installed publisher/ID by
/// the host before an update, and grants remain empty until explicit consent.
#[derive(Debug)]
pub struct InspectedPackage {
    manifest: PluginManifest,
    signature_status: SignatureStatus,
    archive_sha256: [u8; 32],
}
impl InspectedPackage {
    pub fn manifest(&self) -> &PluginManifest {
        &self.manifest
    }
    pub fn signature_status(&self) -> &SignatureStatus {
        &self.signature_status
    }
    pub fn archive_sha256(&self) -> [u8; 32] {
        self.archive_sha256
    }
}

struct Entry<'a> {
    name: &'a str,
    offset: usize,
    /// Central CRC, compressed size and uncompressed size.
    crc: u32,
    compressed: usize,
    plain: usize,
    method: u16,
    /// Needed version, flags, method, modification time and date (shared
    /// verbatim by local/central headers when data descriptors are excluded).
    metadata: &'a [u8],
}

type Check<T> = Result<T, String>;
fn slice(s: &[u8], i: usize, n: usize) -> Check<&[u8]> {
    s.get(i..i.checked_add(n).ok_or("ZIP range overflow")?)
        .ok_or_else(|| "Truncated FNSX record".into())
}
fn u16le(s: &[u8], i: usize) -> Check<u16> {
    Ok(u16::from_le_bytes(slice(s, i, 2)?.try_into().unwrap()))
}
fn u32le(s: &[u8], i: usize) -> Check<u32> {
    Ok(u32::from_le_bytes(slice(s, i, 4)?.try_into().unwrap()))
}
fn fail<T>(msg: &'static str) -> Check<T> {
    Err(msg.into())
}

fn inventory(bytes: &[u8]) -> Check<(Vec<Entry<'_>>, usize)> {
    if bytes.len() > MAX_ARCHIVE_BYTES {
        return fail("FNSX exceeds archive byte limit");
    }
    let end = bytes
        .len()
        .checked_sub(22)
        .ok_or("Missing ZIP end record")?;
    let e = &bytes[end..];
    if &e[..4] != b"PK\x05\x06"
        || u16le(e, 4)? != 0
        || u16le(e, 6)? != 0
        || u16le(e, 8)? != u16le(e, 10)?
        || u16le(e, 20)? != 0
    {
        return fail("Expected one ordinary ZIP32 archive without comments");
    }
    let count = u16le(e, 10)? as usize;
    if !(3..=MAX_ENTRIES).contains(&count) {
        return fail("FNSX entry count outside limits");
    }
    let start = u32le(e, 16)? as usize;
    if start.checked_add(u32le(e, 12)? as usize) != Some(end) {
        return fail("Invalid central directory size or offset");
    }
    let mut cd = slice(bytes, start, end - start)?;
    let mut entries = Vec::with_capacity(count);
    let mut names = BTreeSet::new();
    let mut total = 0usize;
    for _ in 0..count {
        let c = slice(cd, 0, 46)?;
        if &c[..4] != b"PK\x01\x02"
            || u16le(c, 30)? != 0
            || u16le(c, 32)? != 0
            || u16le(c, 34)? != 0
            || u16le(c, 6)? > 20
        {
            return fail("Unsupported ZIP metadata, split archive, comment, or extra field");
        }
        let name_len = u16le(c, 28)? as usize;
        let name =
            std::str::from_utf8(slice(cd, 46, name_len)?).map_err(|_| "Non-UTF8 file name")?;
        if name != "manifest.json" && name != "signature.sig" {
            validate_payload_path(name)?;
        }
        if !names.insert(name) {
            return fail("Duplicate archive entry");
        }
        let attributes = u32le(c, 38)?;
        let file_type = (attributes >> 16) & 0o170000;
        // Unix file types, DOS volume-label / directory / device and Windows reparse points.
        // Recognize DOS, Unix and Windows NTFS creators. Unknown attribute
        // encodings cannot safely establish an ordinary file.
        if !matches!(c[5], 0 | 3 | 10)
            || !matches!(file_type, 0 | 0o100000)
            || attributes & (0x08 | 0x10 | 0x40 | 0x400) != 0
        {
            return fail("FNSX entries must be regular files");
        }
        let method = u16le(c, 10)?;
        let flags = u16le(c, 8)?;
        let allowed_flags = if method == 8 { 0x0806 } else { 0x0800 };
        if !matches!(method, 0 | 8) || flags & !allowed_flags != 0 {
            return fail("Unsupported ZIP compression, data descriptor, encryption or flags");
        }
        let plain = u32le(c, 24)? as usize;
        let compressed = u32le(c, 20)? as usize;
        let limit = match name {
            "manifest.json" => MAX_MANIFEST_BYTES,
            "signature.sig" => 96,
            _ => MAX_FILE_BYTES,
        };
        total = total.checked_add(plain).ok_or("Invalid total size")?;
        if plain > limit
            || total > MAX_TOTAL_FILE_BYTES
            || (method == 0 && compressed != plain)
            || (name == "signature.sig" && plain != 96)
        {
            return fail("FNSX file size or total size outside limits");
        }
        entries.push(Entry {
            name,
            offset: u32le(c, 42)? as usize,
            crc: u32le(c, 16)?,
            compressed,
            plain,
            method,
            metadata: &c[6..16],
        });
        cd = &cd[46 + name_len..];
    }
    if !cd.is_empty()
        || !["manifest.json", "module.wasm", "ui/index.html"]
            .iter()
            .all(|n| names.contains(*n))
    {
        return fail("Invalid inventory or missing required file");
    }
    for p in &names {
        for (i, _) in p.match_indices('/') {
            if names.contains(&p[..i]) {
                return fail("ZIP file/directory name collision");
            }
        }
    }
    entries.sort_unstable_by_key(|e| e.offset);
    Ok((entries, start))
}

fn unpack(e: &Entry<'_>, packed: &[u8]) -> Check<Vec<u8>> {
    let v = if e.method == 0 {
        packed.to_vec()
    } else {
        // One spare byte distinguishes malformed streams whose output exceeds
        // their claimed size. Plain-size budgets have been checked already.
        let mut v = vec![0u8; e.plain + 1];
        let mut decoder = Decompress::new(false);
        let status = decoder
            .decompress(packed, &mut v, FlushDecompress::Finish)
            .map_err(|_| "Invalid deflate stream")?;
        if status != Status::StreamEnd
            || decoder.total_in() != packed.len() as u64
            || decoder.total_out() != e.plain as u64
        {
            return fail("Deflate boundaries differ from archive inventory");
        }
        v.truncate(e.plain);
        v
    };
    if crc32fast::hash(&v) != e.crc {
        return fail("ZIP file checksum mismatch");
    }
    Ok(v)
}

/// Validate envelope, exact SHA-256 inventory and optional detached Ed25519
/// signature. Does not grant permissions, accept a publisher as authorized
/// for an ID, check the installed FNS version, or load any WASM/UI code.
pub fn inspect_package(archive: &[u8], trusted_keys: &[[u8; 32]]) -> Check<InspectedPackage> {
    let (entries, cd_start) = inventory(archive)?;
    let locals = &archive[..cd_start];
    let mut next = 0usize;
    let mut manifest_bytes = None;
    let mut signature = None;
    let mut hashes = BTreeMap::new();
    for e in entries {
        if e.offset != next {
            return fail("Overlapping, hidden or unindexed ZIP data");
        }
        let l = slice(locals, next, 30)?;
        if &l[..4] != b"PK\x03\x04"
            || &l[4..14] != e.metadata
            || u32le(l, 14)? != e.crc
            || u32le(l, 18)? as usize != e.compressed
            || u32le(l, 22)? as usize != e.plain
            || u16le(l, 26)? as usize != e.name.len()
            || u16le(l, 28)? != 0
        {
            return fail("Local ZIP record disagrees with central directory");
        }
        next += 30;
        if slice(locals, next, e.name.len())? != e.name.as_bytes() {
            return fail("ZIP file names disagree");
        }
        next += e.name.len();
        let data = unpack(&e, slice(locals, next, e.compressed)?)?;
        next += e.compressed;
        match e.name {
            "manifest.json" => manifest_bytes = Some(data),
            "signature.sig" => signature = Some(data),
            name => {
                if name == "module.wasm" {
                    // This is a type marker, NOT validation of executable logic.
                    if !data.starts_with(b"\0asm\x01\0\0\0") {
                        return fail("Expected a WASM v1 core module");
                    }
                } else if std::str::from_utf8(&data).is_err() || data.contains(&0) {
                    return fail("Expected UTF-8 UI source without NUL");
                }
                hashes.insert(name.to_owned(), format!("{:x}", Sha256::digest(&data)));
            }
        }
    }
    if next != cd_start {
        return fail("Unindexed ZIP data");
    }
    let raw = manifest_bytes.ok_or("Missing manifest")?;
    let manifest = PluginManifest::parse(&raw)?;
    if hashes != manifest.files {
        return fail("Manifest inventory or SHA-256 payload digest mismatch");
    }
    let signature_status = verify_signature(&raw, signature.as_deref(), trusted_keys)?;
    Ok(InspectedPackage {
        manifest,
        signature_status,
        archive_sha256: Sha256::digest(archive).into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};
    const WASM: &[u8] = b"\0asm\x01\0\0\0";
    const PAGE: &[u8] = b"<!doctype html><title>FNS demo</title>";

    fn archive(method: CompressionMethod, page: &[u8]) -> Vec<u8> {
        let manifest = serde_json::json!({
            "format_version":1, "id":"org.example.demo", "author":"Example",
            "version":"1.0.0", "min_fns_version":"4.0.5",
            "files":{"module.wasm":format!("{:x}",Sha256::digest(WASM)),
                     "ui/index.html":format!("{:x}",Sha256::digest(PAGE))}
        })
        .to_string();
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in [
            ("manifest.json", manifest.as_bytes()),
            ("module.wasm", WASM),
            ("ui/index.html", page),
        ] {
            writer
                .start_file(
                    name,
                    SimpleFileOptions::default().compression_method(method),
                )
                .unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn inspect_standard_stored_and_deflated_packages() {
        for method in [CompressionMethod::Stored, CompressionMethod::Deflated] {
            let bytes = archive(method, PAGE);
            let report = inspect_package(&bytes, &[]).unwrap();
            assert_eq!(report.manifest().id, "org.example.demo");
            assert_eq!(*report.signature_status(), SignatureStatus::Unsigned);
            let expected: [u8; 32] = Sha256::digest(&bytes).into();
            assert_eq!(report.archive_sha256(), expected);
        }
    }

    #[test]
    fn refuses_well_formed_archive_with_payload_disagreeing_with_manifest() {
        assert!(inspect_package(&archive(CompressionMethod::Deflated, b"different"), &[]).is_err());
    }

    #[test]
    fn does_not_silently_ignore_extra_bytes_or_mismatched_names() {
        let mut plain = archive(CompressionMethod::Stored, PAGE);
        plain.push(0);
        assert!(inspect_package(&plain, &[]).is_err());
        plain.pop();
        plain[30] = b'z'; // local name, central name unchanged
        assert!(inspect_package(&plain, &[]).is_err());
    }

    #[test]
    fn rejects_special_entries_and_excess_declared_lengths_before_decompression() {
        let bytes = archive(CompressionMethod::Deflated, PAGE);
        let cd = inventory(&bytes).unwrap().1;
        for (off, value) in [(38, 0o120777u32 << 16), (38, 0x400), (24, u32::MAX)] {
            let mut probe = bytes.clone();
            probe[cd + off..cd + off + 4].copy_from_slice(&value.to_le_bytes());
            assert!(inventory(&probe).is_err());
        }
    }

    #[test]
    fn refuses_unsupported_zip_features_and_platform_metadata() {
        let bytes = archive(CompressionMethod::Stored, PAGE);
        let cd = inventory(&bytes).unwrap().1;
        for (off, value) in [(5, 255), (8, 1), (10, 99), (30, 1)] {
            let mut probe = bytes.clone();
            probe[cd + off] = value;
            assert!(inventory(&probe).is_err());
        }
    }

    #[test]
    fn rejects_truncated_archives_without_panicking() {
        let zip = archive(CompressionMethod::Stored, PAGE);
        for n in 0..zip.len() {
            assert!(inspect_package(&zip[..n], &[]).is_err());
        }
    }
}
