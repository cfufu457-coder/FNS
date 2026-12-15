//! Electron's single-board *.fns.json format and compatible full snapshots.
//! Graph conversion is transactional: return a new value or reject the whole
//! input. Never trust HTML as safe here; rendering is a separate boundary.
use super::MAX_BYTES;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_BOARDS: usize = 4096;
const MAX_NOTES: usize = 10_000;
const MAX_TOTAL: usize = 50_000;
const MAX_MARKS: usize = 2048;
const MAX_LINKS: usize = 100_000;
const LIMIT: f64 = 10_000_000.0;

type Checked<T> = Result<T, String>;

fn rows<'a>(item: &'a Value, key: &str, required: bool, max: usize) -> Checked<&'a [Value]> {
    match item.get(key) {
        Some(Value::Array(a)) if a.len() <= max => Ok(a),
        Some(Value::Array(_)) => Err(format!("Слишком длинный список: {key}")),
        None if !required => Ok(&[]),
        _ => Err(format!("Некорректный список: {key}")),
    }
}

fn object(v: &Value) -> Checked<()> {
    if !v.is_object()
        || ["__proto__", "constructor", "prototype"]
            .iter()
            .any(|k| v.get(k).is_some())
    {
        Err("Неверная структура объекта FNS".into())
    } else {
        Ok(())
    }
}

fn typed(item: &Value, keys: &[&str], test: fn(&Value) -> bool) -> Checked<()> {
    for &key in keys {
        if let Some(v) = item.get(key)
            && !v.is_null()
            && !test(v)
        {
            return Err(format!("Неверное значение поля: {key}"));
        }
    }
    Ok(())
}

fn geometry(v: &Value) -> bool {
    v.as_f64()
        .is_some_and(|x| x.is_finite() && x.abs() <= LIMIT)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn validate_graph<'a>(parent: &'a Value, records: &'a [Value], link_key: &str) -> Checked<()> {
    let mut ids = HashSet::new();
    for row in records {
        object(row)?;
        let id = row
            .get("id")
            .and_then(Value::as_str)
            .ok_or("Нет идентификатора")?;
        if !valid_id(id) || !ids.insert(id) {
            return Err("Повторяющийся или повреждённый идентификатор".into());
        }
    }
    let mut seen = HashSet::new();
    for link in rows(parent, link_key, false, MAX_LINKS)? {
        let pair = link
            .as_array()
            .filter(|l| l.len() == 2)
            .ok_or("Неверный формат связи")?;
        let (Some(a), Some(b)) = (pair[0].as_str(), pair[1].as_str()) else {
            return Err("Некорректные концы связи".into());
        };
        if !ids.contains(a) || !ids.contains(b) || a == b || !seen.insert((a.min(b), a.max(b))) {
            return Err(format!("Связь повреждена или дублируется: {link_key}"));
        }
    }
    Ok(())
}

pub(super) fn validate(data: &Value) -> Checked<()> {
    object(data)?;
    typed(data, &["settings", "theme"], Value::is_object)?;
    if let Some(settings) = data.get("settings").filter(|s| !s.is_null()) {
        object(settings)?;
        typed(settings, &["lang"], Value::is_string)?;
        typed(settings, &["appOpacity", "bgOpacity"], geometry)?;
        typed(
            settings,
            &[
                "transition",
                "showShapes",
                "showBlobs",
                "alwaysOnTop",
                "cutsceneOn",
                "blurOnInactive",
                "askTrain",
            ],
            Value::is_boolean,
        )?;
    }
    if let Some(theme) = data.get("theme").filter(|t| !t.is_null()) {
        object(theme)?;
        typed(theme, &["b1", "b2", "b3", "thread"], Value::is_string)?;
    }
    let boards = rows(data, "boards", true, MAX_BOARDS)?;
    validate_graph(data, boards, "boardLinks")?;
    let mut total = 0;
    for board in boards {
        typed(board, &["name"], Value::is_string)?;
        typed(board, &["x", "y"], geometry)?;
        typed(board, &["created", "updated"], Value::is_number)?;
        let notes = rows(board, "notes", true, MAX_NOTES)?;
        total += notes.len();
        if total > MAX_TOTAL {
            return Err("Превышено общее число заметок".into());
        }
        // Every board is directly opened by the renderer as a graph.
        rows(board, "links", true, MAX_LINKS)?;
        validate_graph(board, notes, "links")?;
        for note in notes {
            typed(
                note,
                &["html", "text", "flag", "bg", "tpl", "tplCustom", "img"],
                Value::is_string,
            )?;
            typed(note, &["x", "y", "w", "h", "rot"], geometry)?;
            typed(note, &["created", "updated"], Value::is_number)?;
            typed(note, &["paperLines", "exp", "paper"], Value::is_boolean)?;
            for image in rows(note, "imgs", false, 4096)? {
                object(image)?;
                typed(image, &["id", "src", "align"], Value::is_string)?;
                typed(image, &["w", "x", "y"], geometry)?;
            }
            let marks = rows(note, "marks", false, MAX_MARKS)?;
            validate_graph(note, marks, "markLinks")?;
            for mark in marks {
                typed(mark, &["fx", "fy"], geometry)?;
                typed(mark, &["c"], Value::is_string)?;
            }
        }
    }
    Ok(())
}

// Imported IDs are never used as selectors. Integers and their string forms can
// refer to each other; ambiguous collisions are rejected, not silently merged.
fn source_id(v: &Value) -> Checked<String> {
    match v {
        Value::String(s) if !s.is_empty() && s.len() <= 512 => Ok(s.clone()),
        Value::Number(n) if n.is_i64() || n.is_u64() => Ok(n.to_string()),
        _ => Err("Неверный исходный идентификатор".into()),
    }
}

fn remap(parent: &mut Value, group: &str, edges: &str, prefix: &str, max: usize) -> Checked<()> {
    let mut ids = HashMap::new();
    rows(parent, group, true, max)?;
    let records = parent[group]
        .as_array_mut()
        .ok_or("Нет объектов для импорта")?;
    for (i, record) in records.iter_mut().enumerate() {
        object(record)?;
        let id = format!("{prefix}_{i}");
        if let Some(v) = record.get("id")
            && ids.insert(source_id(v)?, id.clone()).is_some()
        {
            return Err("В исходном файле повторяются идентификаторы".into());
        }
        record["id"] = Value::String(id);
    }
    let mut links = vec![];
    for pair in rows(parent, edges, false, MAX_LINKS)? {
        let pair = pair
            .as_array()
            .filter(|p| p.len() == 2)
            .ok_or("Связь должна иметь два конца")?;
        let lookup = |v| {
            ids.get(&source_id(v)?)
                .ok_or_else(|| "Отсутствует объект для связи".to_string())
        };
        links.push(json!([lookup(&pair[0])?, lookup(&pair[1])?]));
    }
    parent[edges] = Value::Array(links);
    Ok(())
}

fn legacy_alias(v: &mut Value, old: &str, new: &str) -> Checked<()> {
    let object = v.as_object_mut().ok_or("Ожидался объект")?;
    if let Some(value) = object.remove(old) {
        if object.contains_key(new) {
            return Err(format!("Неоднозначные поля: {old}, {new}"));
        }
        object.insert(new.into(), value);
    }
    Ok(())
}

// Check the UTF-8 size of the normalized, escaped value without ever
// allocating another multi-megabyte JSON snapshot just to count its bytes.
fn size_ok(v: &Value) -> Checked<()> {
    struct Budget(usize);
    impl std::io::Write for Budget {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0 = self
                .0
                .checked_sub(buf.len())
                .ok_or_else(|| std::io::Error::other("Превышен размер данных 64 МиБ"))?;
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    serde_json::to_writer(Budget(MAX_BYTES), v).map_err(|e| e.to_string())
}

pub(super) fn merge(
    mut current: Value,
    mut incoming: Value,
    fallback: String,
    x: f64,
    y: f64,
) -> Checked<Value> {
    validate(&current)?;
    object(&incoming)?;
    if fallback.len() > 1024 {
        return Err("Некорректное название для импортируемых досок".into());
    }
    size_ok(&incoming)?;
    if !x.is_finite() || !y.is_finite() || x.abs() > LIMIT || y.abs() > LIMIT {
        return Err("Неверная позиция карточек".into());
    }
    if let Some(app) = incoming.get("app")
        && app.as_str() != Some("FNS")
    {
        return Err("Ожидался файл FNS".into());
    }
    let has_group = incoming.get("boards").is_some();
    let has_single = incoming.get("board").is_some();
    let has_notes = incoming.get("notes").is_some();
    if [has_group, has_single, has_notes]
        .iter()
        .filter(|v| **v)
        .count()
        != 1
    {
        return Err("Ожидалась доска FNS или копия рабочего пространства".into());
    }
    if !has_group {
        let single = if has_single {
            incoming["board"].take()
        } else {
            incoming
        };
        incoming = Value::Object(serde_json::Map::new());
        incoming["boards"] = Value::Array(vec![single]);
    }
    legacy_alias(&mut incoming, "board_links", "boardLinks")?;
    let boards = rows(&incoming, "boards", true, MAX_BOARDS)?;
    let existing = rows(&current, "boards", true, MAX_BOARDS)?;
    if boards.is_empty() || existing.len() + boards.len() > MAX_BOARDS {
        return Err("Неверное количество досок".into());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let stamp = now.as_millis() as u64;
    let used: HashSet<_> = existing.iter().filter_map(|b| b["id"].as_str()).collect();
    let prefix = (0..=used.len())
        .map(|i| format!("bi{}_{i}", now.as_nanos()))
        .find(|key| !used.iter().any(|id| id.starts_with(key)))
        .ok_or("Не удалось создать ID")?;
    let origin = |axis: &str| {
        boards
            .iter()
            .filter_map(|b| b[axis].as_f64())
            .reduce(f64::min)
            .unwrap_or(0.0)
    };
    let (left, top) = (origin("x"), origin("y"));
    remap(&mut incoming, "boards", "boardLinks", &prefix, MAX_BOARDS)?;
    let mut imported = incoming["boards"].take();
    let additions = imported.as_array_mut().ok_or("Нет досок")?;
    let mut total = 0;
    for (i, board) in additions.iter_mut().enumerate() {
        typed(board, &["name"], Value::is_string)?;
        typed(board, &["x", "y"], geometry)?;
        let title = board["name"].as_str().map(str::trim).unwrap_or_default();
        if title.is_empty() {
            board["name"] = Value::String(fallback.clone());
        }
        let dx = board["x"]
            .as_f64()
            .map(|n| n - left)
            .unwrap_or((i % 4) as f64 * 280.0);
        let dy = board["y"]
            .as_f64()
            .map(|n| n - top)
            .unwrap_or((i / 4) as f64 * 210.0);
        board["x"] = json!(x + dx);
        board["y"] = json!(y + dy);
        for key in ["created", "updated"] {
            if board[key].is_null() {
                board[key] = json!(stamp);
            }
        }
        total += rows(board, "notes", true, MAX_NOTES)?.len();
        if total > MAX_TOTAL {
            return Err("Слишком много заметок".into());
        }
        let note_prefix = format!("n{stamp}_{i}");
        remap(board, "notes", "links", &note_prefix, MAX_NOTES)?;
        for (j, note) in board["notes"]
            .as_array_mut()
            .ok_or("Некорректные заметки")?
            .iter_mut()
            .enumerate()
        {
            legacy_alias(note, "mark_links", "markLinks")?;
            legacy_alias(note, "paper_lines", "paperLines")?;
            if note["x"].is_null() {
                note["x"] = json!(8000 + (j % 4) * 270);
            }
            if note["y"].is_null() {
                note["y"] = json!(8000 + (j / 4) * 210);
            }
            if note.get("marks").is_some() || note.get("markLinks").is_some() {
                if note["marks"].is_null() {
                    note["marks"] = json!([]);
                }
                remap(note, "marks", "markLinks", &format!("m{j}"), MAX_MARKS)?;
            }
        }
    }
    if current["boardLinks"].is_null() {
        current["boardLinks"] = json!([]);
    }
    current["boards"]
        .as_array_mut()
        .ok_or("Нет хранилища")?
        .append(additions);
    current["boardLinks"]
        .as_array_mut()
        .ok_or("Некорректные связи досок")?
        .append(incoming["boardLinks"].as_array_mut().ok_or("Нет связей")?);
    validate(&current)?;
    size_ok(&current)?;
    Ok(current)
}
