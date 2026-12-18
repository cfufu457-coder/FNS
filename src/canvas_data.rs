//! Portable data validation, independent of the desktop raster runtime.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};

pub(super) fn present(board: &Value) -> bool {
    ["modules", "moduleLinks", "moduleAssets"]
        .iter()
        .any(|k| board.get(k).is_some())
}
fn error() -> String {
    "Некорректные данные модулей холста".into()
}
fn safe_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}
fn id<'a>(v: &'a Value, k: &str) -> Result<&'a str, String> {
    v[k].as_str().filter(|s| safe_id(s)).ok_or_else(error)
}
fn dim(v: &Value, min: f64, max: f64) -> bool {
    v.as_f64()
        .is_some_and(|x| x.is_finite() && x >= min && x <= max)
}
fn check_png(v: &Value) -> bool {
    let Some(s) = v
        .as_str()
        .and_then(|s| s.strip_prefix("data:image/png;base64,"))
    else {
        return false;
    };
    if s.len() < 44
        || s.len() > 6 * 1024 * 1024
        || s.len() % 4 != 0
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    {
        return false;
    }
    let Ok(bytes) = STANDARD.decode(&s[..44]) else {
        return false;
    };
    if bytes.len() < 24 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
        return false;
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    w > 0 && h > 0 && w <= 2048 && h <= 2048
}
fn array<'a>(parent: &'a Value, k: &str, cap: usize) -> Result<&'a [Value], String> {
    match parent.get(k) {
        None => Ok(&[]),
        Some(Value::Array(a)) if a.len() <= cap => Ok(a),
        _ => Err(error()),
    }
}
pub(super) fn validate(board: &Value) -> Result<(), String> {
    if !present(board) {
        return Ok(());
    }
    let records = array(board, "modules", 32)?;
    let links = array(board, "moduleLinks", 256)?;
    let assets = match board.get("moduleAssets") {
        Some(Value::Object(o)) if o.len() <= 512 => Some(o),
        None => None,
        _ => return Err(error()),
    };
    let mut total = 0;
    for (id1, b) in assets.into_iter().flatten() {
        if !safe_id(id1) || !check_png(b) {
            return Err(error());
        }
        total += b.as_str().unwrap().len();
        if total > 32 * 1024 * 1024 {
            return Err(error());
        }
    }
    let note_ids: BTreeSet<_> = array(board, "notes", 10_000)?
        .iter()
        .filter_map(|n| n["id"].as_str())
        .collect();
    let mut types = HashMap::new();
    for m in records {
        let i = id(m, "id")?;
        let k = id(m, "kind")?;
        let native_raster = k == "raster_editor" && m["version"] == 1;
        if note_ids.contains(i)
            || types.insert(i, native_raster).is_some()
            || !m["version"]
                .as_u64()
                .is_some_and(|v| v > 0 && v <= u32::MAX as u64)
            || !matches!(
                m["mode"].as_str(),
                Some("Normal" | "Minimized" | "Maximized")
            )
            || !dim(&m["pos"]["x"], -1_000_000., 1_000_000.)
            || !dim(&m["pos"]["y"], -1_000_000., 1_000_000.)
            || !dim(&m["size"]["x"], 180., 4096.)
            || !dim(&m["size"]["y"], 120., 4096.)
            || m.get("state").is_none()
            || m["state"].to_string().len() > 1024 * 1024
        {
            return Err(error());
        }
        if native_raster {
            for l in array(&m["state"], "layers", 32)? {
                if let Some(v) = l.get("asset_id").filter(|v| !v.is_null()) {
                    let s = v.as_str().filter(|s| safe_id(s)).ok_or_else(error)?;
                    if !assets.is_some_and(|a| a.contains_key(s)) {
                        return Err(error());
                    }
                }
            }
        }
    }
    let mut seen = BTreeSet::new();
    for l in links {
        let f = id(&l["from"], "module_id")?;
        let t = id(&l["to"], "module_id")?;
        let fp = id(&l["from"], "port_key")?;
        let tp = id(&l["to"], "port_key")?;
        let source = types.get(f).ok_or_else(error)?;
        if f == t || !seen.insert((f, fp, t, tp)) || *source && fp != "image_out" {
            return Err(error());
        }
        if let Some(target) = types.get(t) {
            if *target && tp != "image_in" {
                return Err(error());
            }
        } else if !note_ids.contains(t) || !matches!(tp, "note-image" | "slide-image") {
            return Err(error());
        }
    }
    Ok(())
}
pub(super) fn validate_portable_assets(board: &Value) -> Result<(), String> {
    // Portable transfers must reject a truncated IDAT rather than claim a
    // successful import of a board which cannot reopen. Routine local saves
    // check the bounded format, not a second decode of each trusted layer.
    let mut expected = HashMap::new();
    for row in array(board, "modules", 32)? {
        if row["kind"]!="raster_editor" || row["version"]!=1 {continue;}
        let state=&row["state"];
        let width=state["width"].as_u64().filter(|n|(1..=2048).contains(n)).ok_or_else(error)? as u32;
        let height=state["height"].as_u64().filter(|n|(1..=2048).contains(n)).ok_or_else(error)? as u32;
        for l in array(state,"layers",16)? {
            if let Some(key)=l["asset_id"].as_str(){
                if expected.insert(key,(width,height)).is_some_and(|old|old!=(width,height)){return Err(error())}
            }
        }
    }
    if let Some(table) = board["moduleAssets"].as_object() {
        for (key,value) in table {
            let encoded = value
                .as_str()
                .and_then(|v| v.strip_prefix("data:image/png;base64,"))
                .ok_or_else(error)?;
            if !check_png(value) {
                return Err(error());
            }
            let bytes = STANDARD.decode(encoded).map_err(|_| error())?;
            let mut reader = image::ImageReader::with_format(
                std::io::Cursor::new(bytes),
                image::ImageFormat::Png,
            );
            let mut limits = image::Limits::default();
            limits.max_image_width = Some(2048);
            limits.max_image_height = Some(2048);
            limits.max_alloc = Some(20 * 1024 * 1024);
            reader.limits(limits);
            let rgba=reader.decode().map_err(|_| error())?;
            if expected.get(key.as_str()).is_some_and(|&(w,h)|rgba.width()!=w||rgba.height()!=h){return Err(error())}
        }
    }
    Ok(())
}
pub(super) fn remap(
    board: &mut Value,
    note_ids: &HashMap<String, String>,
    prefix: &str,
) -> Result<(), String> {
    if !present(board) {
        return Ok(());
    }
    let mut module_ids = HashMap::new();
    if let Some(a) = board.get_mut("modules").and_then(Value::as_array_mut) {
        for (i, w) in a.iter_mut().enumerate() {
            let old = id(w, "id")?.to_owned();
            let new = format!("{prefix}_{i}");
            w["id"] = Value::String(new.clone());
            module_ids.insert(old, new);
        }
    }
    if let Some(a) = board.get_mut("moduleLinks").and_then(Value::as_array_mut) {
        for l in a {
            for side in ["from", "to"] {
                let old = id(&l[side], "module_id")?;
                let new = module_ids
                    .get(old)
                    .or_else(|| note_ids.get(old))
                    .ok_or_else(error)?
                    .clone();
                l[side]["module_id"] = Value::String(new);
            }
        }
    }
    Ok(())
}
