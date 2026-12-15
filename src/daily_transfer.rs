//! Validate private day pages and merge backups without replacing either
//! document when two installations saved different entries for the same day.
use std::collections::HashSet;

use serde_json::{Map, Value};

use super::{Checked, object, rows, valid_date_key, valid_id};

const MAX_DAYS: usize = 2048;
const MAX_CHECKS: usize = 100;
const MAX_ALTERNATES: usize = 20;
const MAX_IMAGE_URL: usize = 2 * 1024 * 1024;

fn value_map(days: &Value) -> Checked<Option<&Map<String, Value>>> {
    if days.is_null() {
        return Ok(None);
    }
    let map = days.as_object().ok_or("Некорректный архив дней")?;
    if map.len() > MAX_DAYS {
        return Err("Слишком много сохранённых дней".into());
    }
    Ok(Some(map))
}

fn ascii_b64(v: u8) -> Option<u8> {
    match v {
        b'A'..=b'Z' => Some(v - b'A'),
        b'a'..=b'z' => Some(v - b'a' + 26),
        b'0'..=b'9' => Some(v - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub(super) fn safe_raster(image: &Value, max_url: usize) -> bool {
    if image.is_null() {
        return true;
    }
    let Some(url) = image.as_str() else {
        return false;
    };
    if url.len() > max_url {
        return false;
    }
    let Some((kind, data)) = url.split_once(',') else {
        return false;
    };
    if kind.len() > 28 || data.len() < 16 || data.len() % 4 != 0 {
        return false;
    }
    let core = data.trim_end_matches('=');
    if data.len() - core.len() > 2 || !core.bytes().all(|c| ascii_b64(c).is_some()) {
        return false;
    }
    let mut prefix = [0_u8; 12];
    for (i, q) in data.as_bytes()[..16].as_chunks::<4>().0.iter().enumerate() {
        let [Some(a), Some(b), Some(c), Some(d)] = [
            ascii_b64(q[0]),
            ascii_b64(q[1]),
            ascii_b64(q[2]),
            ascii_b64(q[3]),
        ] else {
            return false;
        };
        prefix[3 * i] = (a << 2) | (b >> 4);
        prefix[3 * i + 1] = (b << 4) | (c >> 2);
        prefix[3 * i + 2] = (c << 6) | d;
    }
    match kind.to_ascii_lowercase().as_str() {
        "data:image/jpeg;base64" | "data:image/jpg;base64" => {
            prefix.starts_with(&[0xff, 0xd8, 0xff])
        }
        "data:image/png;base64" => prefix.starts_with(b"\x89PNG\r\n\x1a\n"),
        "data:image/gif;base64" => prefix.starts_with(b"GIF87a") || prefix.starts_with(b"GIF89a"),
        "data:image/webp;base64" => prefix.starts_with(b"RIFF") && &prefix[8..] == b"WEBP",
        _ => false,
    }
}

fn text(item: &Value, key: &str, max: usize, empty: bool) -> Checked<()> {
    if item[key]
        .as_str()
        .is_some_and(|s| (empty || !s.trim().is_empty()) && s.chars().take(max + 1).count() <= max)
    {
        Ok(())
    } else {
        Err(format!("Некорректное поле записи дня: {key}"))
    }
}

fn document(day: &Value) -> Checked<()> {
    object(day)?;
    text(day, "title", 120, true)?;
    text(day, "text", 8192, true)?;
    if !day
        .get("image")
        .is_some_and(|image| safe_raster(image, MAX_IMAGE_URL))
    {
        return Err("Фотография записи дня некорректна или больше 2 МиБ".into());
    }
    let mut ids = HashSet::new();
    for check in rows(day, "checks", true, MAX_CHECKS)? {
        object(check)?;
        let id = check["id"]
            .as_str()
            .filter(|s| valid_id(s))
            .ok_or("Неверный ID дела")?;
        if !ids.insert(id) || !check["done"].is_boolean() {
            return Err("Некорректный чек-лист записи дня".into());
        }
        text(check, "text", 240, false)?;
    }
    Ok(())
}

pub(super) fn validate(days: &Value) -> Checked<()> {
    for (date, day) in value_map(days)?.into_iter().flatten() {
        if !valid_date_key(date) {
            return Err("Неверная дата записи".into());
        }
        document(day)?;
        for copy in rows(day, "alternates", false, MAX_ALTERNATES)? {
            if copy.get("alternates").is_some() {
                return Err("Вложенные копии записи дня не поддерживаются".into());
            }
            document(copy)?;
        }
    }
    Ok(())
}

fn nonempty(day: &Value) -> bool {
    ["title", "text", "image"]
        .iter()
        .any(|key| day[*key].as_str().is_some_and(|s| !s.is_empty()))
        || day["checks"].as_array().is_some_and(|v| !v.is_empty())
}

pub(super) fn contains_content(days: &Value) -> bool {
    days.as_object().is_some_and(|map| {
        map.values().any(|day| {
            nonempty(day)
                || day["alternates"]
                    .as_array()
                    .is_some_and(|arr| arr.iter().any(nonempty))
        })
    })
}

fn same(a: &Value, b: &Value) -> bool {
    ["title", "text", "image"]
        .iter()
        .all(|key| a[*key] == b[*key])
        && match (a["checks"].as_array(), b["checks"].as_array()) {
            (Some(x), Some(y)) => {
                x.len() == y.len()
                    && x.iter()
                        .zip(y)
                        .all(|(m, n)| m["text"] == n["text"] && m["done"] == n["done"])
            }
            _ => false,
        }
}

fn merge_document(current: &mut Map<String, Value>, date: &str, document: Value) -> Checked<()> {
    if !nonempty(&document) {
        return Ok(());
    }
    if !current.contains_key(date) {
        if current.len() >= MAX_DAYS {
            return Err("После импорта будет слишком много сохранённых дней".into());
        }
        current.insert(date.to_owned(), document);
        return Ok(());
    }
    let day = current.get_mut(date).ok_or("Нет записи дня")?;
    if same(day, &document)
        || rows(day, "alternates", false, MAX_ALTERNATES)?
            .iter()
            .any(|copy| same(copy, &document))
    {
        return Ok(());
    }
    if !nonempty(day) {
        let copies = day.get_mut("alternates").map(Value::take);
        *day = document;
        if let Some(copies) = copies {
            day["alternates"] = copies;
        }
    } else {
        if day["alternates"].is_null() {
            day["alternates"] = Value::Array(Vec::new());
        }
        let copies = day["alternates"]
            .as_array_mut()
            .ok_or("Некорректные копии записи дня")?;
        if copies.len() >= MAX_ALTERNATES {
            return Err(format!(
                "Для {date} уже сохранено 20 копий. Импорт остановлен."
            ));
        }
        copies.push(document);
    }
    Ok(())
}

/// Both maps have already been validated. Mixed-version callers may omit days.
pub(super) fn merge(current: &mut Value, incoming: Value) -> Checked<()> {
    // Stay a no-op on a legacy/profile-only backup; don't write placeholder
    // dates when an old profile has never used the dashboard.
    if !contains_content(&incoming) {
        return Ok(());
    }
    let Value::Object(source) = incoming else {
        return Err("Нет записей дня".into());
    };
    if current["days"].is_null() {
        current["days"] = Value::Object(Map::new());
    }
    let live = current["days"]
        .as_object_mut()
        .ok_or("Некорректный архив дней")?;
    for (date, mut primary) in source {
        let copies = primary.as_object_mut().and_then(|d| d.remove("alternates"));
        merge_document(live, &date, primary)?;
        if let Some(Value::Array(copies)) = copies {
            for copy in copies {
                merge_document(live, &date, copy)?;
            }
        }
    }
    Ok(())
}
