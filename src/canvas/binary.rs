//! Built-in (not third-party) PNG asset transport. The renderer gets opaque IDs;
//! portable workspace files keep their original, self-contained representation.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{Arc, Mutex};

use crate::storage::migration::canvas_data::{archive_hash, valid_archive, decode_archive, ARCHIVE_DATA};

const ARCHIVE_PREFIX: &str = "fns-ora:";
const PREFIX: &str = "fns-png:";
const DATA: &str = "data:image/png;base64,";
const MAX: usize = 4 * 1024 * 1024;
#[derive(Clone, Default)]
pub struct BinaryAssets(Arc<Mutex<Inner>>);
#[derive(Default)]
pub struct Refs {
    assets: BTreeSet<String>,
    notes: BTreeSet<(String,String)>,
    pub(super) expanded: usize,
}
impl Refs {
    pub(super) fn note(&mut self,board:&str,id:&str) {
        self.assets.insert(id.into());self.notes.insert((board.into(),id.into()));
    }
}
#[derive(Default)]
struct Inner {
    bytes: BTreeMap<String, Arc<[u8]>>,
    active_board: String,
    visible: BTreeSet<String>,
    disk: BTreeSet<String>,
    note_grants: BTreeSet<(String,String)>,
    pending_notes: BTreeMap<(String,String),std::time::Instant>,
    undo_notes: VecDeque<(String,String)> ,
    total: usize,
}
// `png_` is the format for new trusted modules. Keep `fls_` for earlier
// portable workspaces; both names must verify the exact same content digest.
fn content_hash(id: &str) -> Option<&str> {
    id.strip_prefix("png_").or_else(|| id.strip_prefix("fls_")).filter(|hash| {
        hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}
pub fn is_id(id: &str) -> bool {
    content_hash(id).is_some()
}
pub(crate) fn is_archive(id: &str) -> bool {
    archive_hash(id).is_some()
}
pub(crate) fn is_stored_id(id: &str) -> bool {
    is_id(id) || is_archive(id)
}
pub(super) fn portable_archive(b: &[u8]) -> String {
    format!("{ARCHIVE_DATA}{}", STANDARD.encode(b))
}
impl BinaryAssets {
    pub fn marker(id: &str) -> String {
        let prefix = if is_archive(id) { ARCHIVE_PREFIX } else { PREFIX };
        format!("{prefix}{id}")
    }
    pub fn put(&self, id: &str, b: &[u8]) -> Result<String, String> {
        let valid = if is_archive(id) {
            valid_archive(id, b)
        } else {
            is_id(id)
                && b.len() <= MAX
                && b.starts_with(b"\x89PNG\r\n\x1a\n")
                && content_hash(id) == Some(format!("{:x}", Sha256::digest(b)).as_str())
        };
        if !valid {
            return Err("Invalid binary module asset".into());
        }
        let mut i = self.0.lock().map_err(|_| "PNG store unavailable")?;
        if !i.bytes.contains_key(id) {
            if i.total.saturating_add(b.len()) > 128 * 1024 * 1024 {
                return Err("PNG cache budget exceeded".into());
            }
            i.total += b.len();
            i.bytes.insert(id.to_owned(), Arc::from(b));
        }
        Ok(Self::marker(id))
    }
    pub fn get(&self, id: &str) -> Option<Arc<[u8]>> {
        self.0.lock().ok()?.bytes.get(id).cloned()
    }
    pub fn active<'a>(&self, board: &str, ids: impl Iterator<Item = &'a String>) {
        if let Ok(mut i) = self.0.lock() {
            i.active_board = board.to_owned();
            i.visible = ids.filter(|s| is_stored_id(s)).cloned().collect();
        }
    }
    // Only the explicit link dispatcher and validated durable PNGs can grant
    // this capability. A note remains readable after deleting the sender, and
    // in the workspace-wide Notes view. Other boards cannot guess this pair.
    pub(super) fn grant_note(&self, board:&str, id:&str) -> Result<(),String> {
        let mut i=self.0.lock().map_err(|_|"PNG store unavailable")?;
        if !super::note_png::board_key(board) || !is_id(id) || !i.bytes.contains_key(id) {
            return Err("Unknown note PNG".into())
        }
        let k=(board.to_string(),id.to_string());
        if !i.note_grants.contains(&k) {
            if i.note_grants.len()>=65_536 {return Err("Note PNG reference limit exceeded".into())}
            i.note_grants.insert(k.clone());i.pending_notes.insert(k,std::time::Instant::now());
        }
        Ok(())
    }
    pub fn image(&self, path: &str) -> Option<Arc<[u8]>> {
        if let Some((board,id))=path.strip_prefix("note-images/").and_then(|tail|tail.split_once('/')) {
            if !super::note_png::board_key(board)||!is_id(id){return None}
            let i=self.0.lock().ok()?;
            return i.note_grants.contains(&(board.into(),id.into())).then(||i.bytes.get(id).cloned()).flatten()
        }
        let (board, id) = path.strip_prefix("canvas-assets/")?.split_once('/')?;
        if !is_id(id) {
            return None;
        }
        let i = self.0.lock().ok()?;
        if i.active_board != board || !i.visible.contains(id) {
            return None;
        }
        i.bytes.get(id).cloned()
    }
    /// Only known storage envelopes are traversed. Never reinterpret arbitrary
    /// strings in document text or inside a module's own saved state.
    fn walk(
        &self,
        v: &mut Value,
        compact: bool,
        refs: &mut Refs,
    ) -> Result<(), String> {
        if let Some(t) = v.get_mut("moduleAssets").and_then(Value::as_object_mut) {
            for (id, value) in t.iter_mut().filter(|(k, _)| is_stored_id(k)) {
                let s = value.as_str().ok_or("Malformed module asset reference")?;
                let is_ora = is_archive(id);
                let prefix = if is_ora { ARCHIVE_DATA } else { DATA };
                if compact {
                    let b = if is_ora {
                        decode_archive(id, s)?
                    } else {
                        if s.len() > 6 * 1024 * 1024 {
                            return Err("Oversize canvas asset".into());
                        }
                        STANDARD.decode(s.strip_prefix(DATA).ok_or("Missing stored PNG bytes")?)
                            .map_err(|_| "Invalid stored PNG")?
                    };
                    *value = Value::String(self.put(id, &b)?);
                } else if s == Self::marker(id) {
                    let bytes = self.get(id).ok_or("Missing native module asset")?;
                    *value = Value::String(format!("{prefix}{}", STANDARD.encode(&bytes)));
                } else if !s.starts_with(prefix) {
                    return Err("Invalid module asset reference".into());
                }
                refs.assets.insert(id.clone());
            }
        }
        let board_id=v.get("id").and_then(Value::as_str).map(str::to_owned);
        if let Some(notes)=v.get_mut("notes").and_then(Value::as_array_mut) {
            for note in notes {super::note_png::transform(self,note,compact,board_id.as_deref(),refs)?}
        }
        if let Some(note)=v.get_mut("note") {super::note_png::transform(self,note,compact,None,refs)?}
        if let Some(boards) = v.get_mut("boards").and_then(Value::as_array_mut) {
            for board in boards {
                self.walk(board, compact, refs)?;
            }
        }
        for field in ["board", "workspace", "db", "current", "content", "incoming"] {
            if let Some(inner) = v.get_mut(field) {
                self.walk(inner, compact, refs)?
            }
        }
        Ok(())
    }
    pub fn compact(&self, v: &mut Value) -> Result<Refs, String> {
        let mut refs = Refs::default();
        self.walk(v, true, &mut refs)?;
        Ok(refs)
    }
    pub fn expand(&self, v: &mut Value) -> Result<Refs, String> {
        let mut refs = Refs::default();
        self.walk(v, false, &mut refs)?;
        Ok(refs)
    }
    pub fn checkpoint(&self, refs: Refs) {
        if let Ok(mut i) = self.0.lock() {
            // An earlier autosave may complete after a port delivery but before
            // the renderer has appended the picture. Do not lose that handoff.
            i.pending_notes.retain(|k,t|!refs.notes.contains(k) && t.elapsed().as_secs()<120);
            let mut active=refs.notes;
            active.extend(i.pending_notes.keys().cloned());
            // Keep a small, bounded session undo cache for notes, even after
            // saving a deletion. Content stays bound to its original board.
            let removed:Vec<_>=i.note_grants.difference(&active).filter(|k|!i.undo_notes.contains(k)).cloned().collect();
            i.undo_notes.retain(|k|!active.contains(k));
            i.undo_notes.extend(removed);
            let mut used:usize=i.undo_notes.iter().filter_map(|(_,id)|i.bytes.get(id)).map(|b|b.len()).sum();
            while i.undo_notes.len()>32 || used>16*1024*1024 {
                let Some((_,id))=i.undo_notes.pop_front() else { break };
                used=used.saturating_sub(i.bytes.get(&id).map_or(0,|b|b.len()));
            }
            active.extend(i.undo_notes.iter().cloned());
            i.disk=refs.assets;
            i.disk.extend(active.iter().map(|(_,id)|id.clone()));
            i.note_grants=active;
            let keep: BTreeSet<_> = i.disk.union(&i.visible).cloned().collect();
            i.bytes.retain(|id, _| keep.contains(id));
            i.total = i.bytes.values().map(|b| b.len()).sum();
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn project_archives_round_trip_on_disk_but_are_not_webview_images() {
        let data = b"PK\x03\x04archive";
        let id = format!("ora_{:x}", Sha256::digest(data));
        let pool = BinaryAssets::default();
        let original = serde_json::json!({"moduleAssets":{(&id):portable_archive(data)}});
        let mut wire = original.clone();
        let refs = pool.compact(&mut wire).unwrap();
        assert_eq!(wire["moduleAssets"][&id], BinaryAssets::marker(&id));
        pool.active("canvas", [&id].into_iter());
        pool.checkpoint(refs);
        assert!(pool.image(&format!("canvas-assets/canvas/{id}")).is_none());
        assert_eq!(&*pool.get(&id).unwrap(), data);
        assert!(pool.put(&id, b"PK\x03\x04different").is_err());
        pool.expand(&mut wire).unwrap();
        assert_eq!(wire, original);
    }
    #[test]
    fn neutral_preview_ids_verify_digest_and_respect_board_scope() {
        let data = b"\x89PNG\r\n\x1a\nframe";
        let id = format!("png_{:x}", Sha256::digest(data));
        let pool = BinaryAssets::default();
        assert_eq!(pool.put(&id, data).unwrap(), BinaryAssets::marker(&id));
        assert!(pool.put(&format!("png_{:064}", 0), data).is_err());
        assert!(!is_id(&id.replace("png_", "preview_")));
        pool.active("active", [&id].into_iter());
        assert_eq!(&*pool.image(&format!("canvas-assets/active/{id}")).unwrap(), data);
        assert!(pool.image(&format!("canvas-assets/other/{id}")).is_none());
    }
    #[test]
    fn resource_is_board_scoped_and_portable_storage_preserves_bytes() {
        let b = b"\x89PNG\r\n\x1a\nfixture";
        let id = format!("fls_{:x}", Sha256::digest(b));
        let pool = BinaryAssets::default();
        let orig = serde_json::json!({"boards":[{"moduleAssets":{(id.clone()):format!("{DATA}{}",STANDARD.encode(b))}}]});
        let mut doc = orig.clone();
        pool.compact(&mut doc).unwrap();
        assert!(!doc.to_string().contains("base64"));
        pool.active("a", [&id].into_iter());
        assert_eq!(&*pool.image(&format!("canvas-assets/a/{id}")).unwrap(), b);
        assert!(pool.image(&format!("canvas-assets/b/{id}")).is_none());
        pool.expand(&mut doc).unwrap();
        assert_eq!(doc, orig);
    }
}
