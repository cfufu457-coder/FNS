//! Built-in (not third-party) PNG asset transport. The renderer gets opaque IDs;
//! portable workspace files keep their original, self-contained representation.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};

const PREFIX: &str = "fns-png:";
const DATA: &str = "data:image/png;base64,";
const MAX: usize = 4 * 1024 * 1024;
#[derive(Clone, Default)]
pub struct BinaryAssets(Arc<Mutex<Inner>>);
#[derive(Default)]
struct Inner {
    bytes: BTreeMap<String, Arc<[u8]>>,
    active_board: String,
    visible: BTreeSet<String>,
    disk: BTreeSet<String>,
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
impl BinaryAssets {
    pub fn marker(id: &str) -> String {
        format!("{PREFIX}{id}")
    }
    pub fn put(&self, id: &str, b: &[u8]) -> Result<String, String> {
        if !is_id(id)
            || b.len() > MAX
            || !b.starts_with(b"\x89PNG\r\n\x1a\n")
            || content_hash(id) != Some(format!("{:x}", Sha256::digest(b)).as_str())
        {
            return Err("Invalid binary PNG asset".into());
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
            i.visible = ids.filter(|s| is_id(s)).cloned().collect();
        }
    }
    pub fn image(&self, path: &str) -> Option<Arc<[u8]>> {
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
        refs: &mut BTreeSet<String>,
    ) -> Result<(), String> {
        if let Some(t) = v.get_mut("moduleAssets").and_then(Value::as_object_mut) {
            for (id, value) in t.iter_mut().filter(|(k, _)| is_id(k)) {
                let s = value.as_str().ok_or("Malformed PNG reference")?;
                if compact {
                    if s.len() > 6 * 1024 * 1024 {
                        return Err("Oversize canvas asset".into());
                    }
                    let b = STANDARD
                        .decode(s.strip_prefix(DATA).ok_or("Missing stored PNG bytes")?)
                        .map_err(|_| "Invalid stored PNG")?;
                    *value = Value::String(self.put(id, &b)?);
                } else if s == Self::marker(id) {
                    let bytes = self.get(id).ok_or("Missing native PNG asset")?;
                    *value = Value::String(format!("{DATA}{}", STANDARD.encode(&bytes)));
                } else if !s.starts_with(DATA) {
                    return Err("Invalid PNG reference".into());
                }
                refs.insert(id.clone());
            }
        }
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
    pub fn compact(&self, v: &mut Value) -> Result<BTreeSet<String>, String> {
        let mut refs = BTreeSet::new();
        self.walk(v, true, &mut refs)?;
        Ok(refs)
    }
    pub fn expand(&self, v: &mut Value) -> Result<BTreeSet<String>, String> {
        let mut refs = BTreeSet::new();
        self.walk(v, false, &mut refs)?;
        Ok(refs)
    }
    pub fn checkpoint(&self, refs: BTreeSet<String>) {
        if let Ok(mut i) = self.0.lock() {
            i.disk = refs;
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
