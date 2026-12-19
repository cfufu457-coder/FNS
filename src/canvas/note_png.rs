//! Only host-created, canonical note-image elements are compacted for IPC.
//! Durable workspace/backup/note files keep ordinary self-contained PNGs.
use super::binary::{BinaryAssets, Refs, is_id};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::Value;
use sha2::{Digest, Sha256};

const SRC: &str = "<img src=\"";
const ALT: &str = "\" alt=\"Рисунок с холста\"";
const DATA: &str = "data:image/png;base64,";
const LOCAL: &str = "./note-images/";
const CAP: usize = 64 * 1024 * 1024;
pub(super) fn board_key(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

pub(super) fn transform(
    pool: &BinaryAssets, note: &mut Value, compact: bool, board: Option<&str>, refs: &mut Refs,
) -> Result<(), String> {
    let Some(html) = note.get("html").and_then(Value::as_str) else {return Ok(())};
    if !html.contains(ALT) {return Ok(())}
    let mut scan = 0;
    let mut copied = 0;
    let mut out = String::new();
    while let Some(off) = html[scan..].find(SRC) {
        let start = scan + off + SRC.len();
        let Some(endoff) = html[start..].find('"') else {break};
        let end = start + endoff;
        scan = end + 1;
        if !html[end..].starts_with(ALT) {continue}
        let src = &html[start..end];
        let wire = if compact {
            let Some(board) = board.filter(|id|board_key(id)) else {continue};
            let Some(encoded) = src.strip_prefix(DATA) else {continue};
            if encoded.len() > (4 * 1024 * 1024_usize).div_ceil(3) * 4 {continue}
            let Ok(bytes) = STANDARD.decode(encoded) else {continue};
            if bytes.len()>4*1024*1024 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {continue}
            let id = format!("png_{:x}", Sha256::digest(&bytes));
            pool.put(&id,&bytes)?;
            pool.grant_note(board,&id)?;
            refs.note(board,&id);
            format!("{LOCAL}{board}/{id}")
        } else {
            let Some(path)=src.strip_prefix(LOCAL) else {continue};
            let (origin,id)=path.split_once('/').filter(|(b,id)|board_key(b)&&is_id(id)).ok_or("Invalid note PNG reference")?;
            if board.is_some_and(|b|b!=origin) {return Err("Note PNG belongs to a different board".into())}
            let bytes=pool.image(&src[2..]).ok_or("Missing note PNG")?;
            let encoded_len=bytes.len().div_ceil(3)*4;
            if out.len()+start-copied+DATA.len()+encoded_len>CAP || refs.expanded.saturating_add(DATA.len()+encoded_len)>CAP {
                return Err("Workspace note PNG budget exceeded".into())
            }
            refs.expanded+=DATA.len()+encoded_len;
            refs.note(origin,id);
            format!("{DATA}{}",STANDARD.encode(bytes))
        };
        out.push_str(&html[copied..start]);out.push_str(&wire);
        copied=end;
    }
    if copied!=0 {
        if out.len()+html.len()-copied>CAP {return Err("Note PNG budget exceeded".into())}
        out.push_str(&html[copied..]);
        note["html"]=Value::String(out);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use crate::canvas::binary::BinaryAssets;
    const PIXEL:&str="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    #[test]
    fn exact_note_copy_survives_sender_deletion_restart_export_rekey_and_undo() {
        let pool=BinaryAssets::default();
        let bytes=STANDARD.decode(PIXEL).unwrap();
        let id=format!("fls_{:x}", Sha256::digest(&bytes));
        let path=format!("note-images/b/{id}");
        let url=format!("./{path}");
        let figure=|src:&str| format!(r#"<p>до</p><img src="{src}" alt="Рисунок с холста"><p>после</p>"#);
        pool.put(&id,&bytes).unwrap();
        assert!(pool.image(&path).is_none());
        pool.grant_note("b",&id).unwrap();
        let copy=json!({"id":"n","html":figure(&url)});
        let mut disk=json!({"boards":[{"id":"b","notes":[copy.clone()]}]});
        let refs=pool.expand(&mut disk).unwrap();
        pool.checkpoint(refs);
        assert!(disk["boards"][0]["modules"].is_null());
        assert_eq!(disk["boards"][0]["notes"][0]["html"],figure(&format!("{DATA}{PIXEL}")));
        assert!(pool.image(&format!("note-images/other/{id}")).is_none());
        let refs=pool.expand(&mut json!({"boards":[{"id":"b","notes":[]}]})).unwrap();
        pool.checkpoint(refs); // browser Undo can restore the recently removed picture
        assert_eq!(&*pool.image(&path).unwrap(),bytes.as_slice());
        let mut wrong=json!({"boards":[{"id":"other","notes":[copy.clone()]}]});
        assert!(pool.expand(&mut wrong).is_err());
        let fresh=BinaryAssets::default();
        let mut imported=disk.clone();
        imported["boards"][0]["id"]=json!("newboard");
        let refs=fresh.compact(&mut imported).unwrap();
        fresh.checkpoint(refs);
        assert!(!imported.to_string().contains("base64"));
        let neutral=format!("png_{:x}",Sha256::digest(&bytes));
        let fresh_path=format!("note-images/newboard/{neutral}");
        assert_eq!(imported["boards"][0]["notes"][0]["html"],figure(&format!("./{fresh_path}")));
        assert_eq!(&*fresh.image(&fresh_path).unwrap(),bytes.as_slice());
        assert!(fresh.image(&path).is_none());
        let mut single=json!({"name":"note","content":{"format":"fns-note","note":imported["boards"][0]["notes"][0]}});
        fresh.expand(&mut single).unwrap();
        assert_eq!(single["content"]["note"]["html"],disk["boards"][0]["notes"][0]["html"]);
        // Never reinterpret literal text or an external image, and never
        // change unrelated photos when exporting a forwarded note.
        let other=r#"&lt;img src="text" alt="Рисунок с холста"&gt;<img src="https://invalid/" alt="Рисунок с холста">"#;
        let mut doc=json!({"id":"b","notes":[{"html":other}]});
        fresh.compact(&mut doc).unwrap();fresh.expand(&mut doc).unwrap();
        assert_eq!(doc["notes"][0]["html"],other);
    }
}
