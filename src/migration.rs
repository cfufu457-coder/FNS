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
const MAX_PLANNER: usize = 2048;
const MAX_FONT_BYTES: usize = 4 * 1024 * 1024;
const MAX_SLIDES: usize = 40;
const MAX_SLIDE_TITLE: usize = 160;
const MAX_SLIDE_BODY: usize = 8000;
const MAX_NOTE_IMAGE_URIS: usize = 2_000_000;
// Give dates at the edge of supported civil years room for every time zone.
const MIN_DATE_MS: i64 = 946_598_400_000;
const MAX_DATE_MS: i64 = 7_258_204_800_000;
pub(super) const WORKSPACE_FORMAT: &str = "fns-workspace";
const WORKSPACE_V1: u64 = 1;
const WORKSPACE_V2: u64 = 2;
const WORKSPACE_V3: u64 = 3;
const WORKSPACE_V4: u64 = 4;
const WORKSPACE_V5: u64 = 5;
const WORKSPACE_V6: u64 = 6;
const WORKSPACE_V7: u64 = 7;
const WORKSPACE_V8: u64 = 8;
const BOARD_FORMAT: &str = "fns-board";
const BOARD_V2: u64 = 2;
const BOARD_V3: u64 = 3;
const BOARD_V4: u64 = 4;
const BOARD_V5: u64 = 5;
const BOARD_V6: u64 = 6;
const BOARD_V7: u64 = 7;
#[path = "canvas_data.rs"]
pub(crate) mod canvas_data;
#[path = "daily_transfer.rs"]
mod daily;
#[path = "slide_image.rs"]
mod slide_image;
#[path = "stamp_mask.rs"]
mod stamp_mask;

const PORTABLE_SETTINGS: &[&str] = &[
    "lang",
    "transition",
    "showShapes",
    "showBlobs",
    "alwaysOnTop",
    "cutsceneOn",
    "blurOnInactive",
    "askTrain",
    "appOpacity",
    "bgOpacity",
    "fontChoice",
    "customFont",
    "showNotes",
    "showToday",
    "showCalendar",
    "navPinned",
    "glassTheme",
    "windowMaterial",
    "dailyMode",
    "hotkeys",
    "quickBoardId",
    "defaultEditorMode",
    "defaultExportFormat",
    "defaultNoteTemplate",
    "defaultNotePaperLines",
    "defaultCardColor",
];

const HOTKEY_DEFAULTS: &[(&str, &str)] = &[
    ("quickNote", "Ctrl+Alt+KeyN"),
    ("today", "Ctrl+Alt+KeyT"),
    ("search", "Ctrl+Alt+KeyF"),
    ("newBoard", "Ctrl+Alt+KeyB"),
    ("browser", "Ctrl+Alt+KeyO"),
];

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

fn ascii_number(value: &[u8]) -> Option<u16> {
    if !value.iter().all(u8::is_ascii_digit) {
        return None;
    }
    value.iter().try_fold(0_u16, |n, &c| {
        n.checked_mul(10)?.checked_add(u16::from(c - b'0'))
    })
}

fn valid_date(value: &Value) -> bool {
    value.as_str().is_some_and(valid_date_key)
}

fn valid_date_key(date: &str) -> bool {
    let s = date.as_bytes();
    if s.len() != 10 || s[4] != b'-' || s[7] != b'-' {
        return false;
    }
    match (
        ascii_number(&s[..4]),
        ascii_number(&s[5..7]),
        ascii_number(&s[8..]),
    ) {
        (Some(y @ 2000..=2199), Some(m @ 1..=12), Some(d)) => {
            let days = match m {
                4 | 6 | 9 | 11 => 30,
                2 if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) => 29,
                2 => 28,
                _ => 31,
            };
            (1..=days).contains(&d)
        }
        _ => false,
    }
}

fn valid_time(value: &Value) -> bool {
    if value.is_null() {
        return true;
    }
    let Some(s) = value.as_str().map(str::as_bytes) else {
        return false;
    };
    s.len() == 5
        && s[2] == b':'
        && matches!(ascii_number(&s[..2]), Some(0..=23))
        && matches!(ascii_number(&s[3..]), Some(0..=59))
}

fn planner_items(value: &Value) -> Checked<&[Value]> {
    if value.is_null() {
        return Ok(&[]);
    }
    object(value)?;
    rows(value, "items", true, MAX_PLANNER)
}

fn validate_planner(value: &Value) -> Checked<()> {
    let mut ids = HashSet::new();
    for item in planner_items(value)? {
        object(item)?;
        let id = item["id"]
            .as_str()
            .ok_or("Нет идентификатора напоминания")?;
        if !valid_id(id)
            || !ids.insert(id)
            || !matches!(item["kind"].as_str(), Some("deadline" | "alarm" | "timer"))
            || !valid_date(&item["date"])
            || !valid_time(&item["time"])
            || (item["kind"].as_str() != Some("deadline") && item["time"].is_null())
            || !item["dueAt"]
                .as_i64()
                .is_some_and(|ms| (MIN_DATE_MS..MAX_DATE_MS).contains(&ms))
            || !item["label"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.chars().take(121).count() <= 120)
            || !item["enabled"].is_boolean()
            || !item["done"].is_boolean()
        {
            return Err("Повреждённое напоминание в рабочем пространстве".into());
        }
        for key in ["boardId", "noteId"] {
            typed(item, &[key], |v| v.as_str().is_some_and(valid_id))?;
        }
    }
    Ok(())
}

fn validate_assistant_profile(profile: &Value) -> Checked<()> {
    if profile.is_null() {
        return Ok(());
    }
    object(profile)?;
    const MAX_SPRITE_URL: usize = 350_000;
    const MAX_NAME: usize = 48;
    if !profile["name"].as_str().is_some_and(|s| {
        !s.trim().is_empty()
            && s.chars().take(MAX_NAME + 1).count() <= MAX_NAME
            && !s.chars().any(|c| {
                c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
    }) || !daily::safe_raster(&profile["idle"], MAX_SPRITE_URL)
        || !daily::safe_raster(&profile["exit"], MAX_SPRITE_URL)
    {
        return Err("Некорректное имя или слишком большой рисунок помощника".into());
    }
    Ok(())
}

fn valid_binding(value: &str) -> bool {
    if let Some(code) = value.strip_prefix("Ctrl+Alt+Shift+") {
        return code
            .strip_prefix("Key")
            .is_some_and(|s| matches!(s.as_bytes(), [b'A'..=b'Z']))
            || code
                .strip_prefix("Digit")
                .is_some_and(|s| matches!(s.as_bytes(), [b'0'..=b'9']));
    }
    if let Some(code) = value.strip_prefix("Ctrl+Alt+") {
        return code
            .strip_prefix("Key")
            .is_some_and(|s| matches!(s.as_bytes(), [b'A'..=b'Y']))
            || code
                .strip_prefix("Digit")
                .is_some_and(|s| matches!(s.as_bytes(), [b'0'..=b'9']));
    }
    value
        .strip_prefix("Ctrl+Shift+Digit")
        .is_some_and(|s| matches!(s.as_bytes(), [b'1'..=b'9']))
}

fn validate_hotkeys(value: &Value) -> Checked<()> {
    if value.is_null() {
        return Ok(());
    }
    object(value)?;
    let fields = value.as_object().ok_or("Неверные горячие клавиши")?;
    if fields
        .keys()
        .any(|action| !HOTKEY_DEFAULTS.iter().any(|(key, _)| key == action))
    {
        return Err("Неизвестное действие для горячей клавиши".into());
    }
    let mut used = HashSet::new();
    for &(action, default) in HOTKEY_DEFAULTS {
        let binding = match fields.get(action) {
            Some(Value::Null) => continue,
            Some(Value::String(key)) if valid_binding(key) => key,
            None => default,
            _ => return Err(format!("Неверная комбинация для действия {action}")),
        };
        if !used.insert(binding) {
            return Err("Одна комбинация назначена на два действия".into());
        }
    }
    Ok(())
}

fn validate_font(settings: &Value) -> Checked<()> {
    if !settings["fontChoice"].is_null()
        && !matches!(
            settings["fontChoice"].as_str(),
            Some("classic" | "modern" | "note-serif" | "note-sans" | "note-mono" | "custom")
        )
    {
        return Err("Неизвестный вариант шрифта".into());
    }
    let font = &settings["customFont"];
    if font.is_null() {
        return Ok(());
    }
    object(font)?;
    let family = font["family"]
        .as_str()
        .ok_or("Отсутствует название шрифта")?;
    let data = font["data"].as_str().ok_or("Отсутствуют данные шрифта")?;
    if family.is_empty()
        || family.chars().take(129).count() > 128
        || family.chars().any(char::is_control)
        || !matches!(
            font["encoding"].as_str(),
            Some("woff2" | "woff" | "truetype" | "opentype")
        )
        || data.len() < 16
        || data.len() % 4 != 0
        || data.len() > MAX_FONT_BYTES.div_ceil(3) * 4
    {
        return Err("Некорректный пользовательский шрифт".into());
    }
    let core = data.trim_end_matches('=');
    let padding = data.len() - core.len();
    let decoded = data.len() / 4 * 3 - padding;
    if padding > 2
        || decoded > MAX_FONT_BYTES
        || !core
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
    {
        return Err("Повреждённые или слишком большие данные шрифта".into());
    }
    Ok(())
}

// Match interchange.js. Adding a reader for a new field is not enough:
// older apps must reject enriched copies rather than open and strip them.
pub(super) fn note_needs_slide_transfer(note: &Value) -> bool {
    note["slides"].as_array().is_some_and(|slides| {
        slides.iter().any(|slide| {
            ["layout", "background", "image"]
                .iter()
                .any(|key| slide.get(key).is_some())
        })
    })
}

fn workspace_has_canvas(value:&Value)->bool {
    value["boards"].as_array().is_some_and(|rows|rows.iter().any(canvas_data::present))
}
fn board_needs_slide_transfer(board: &Value) -> bool {
    board["notes"]
        .as_array()
        .is_some_and(|notes| notes.iter().any(note_needs_slide_transfer))
}

fn workspace_needs_slide_transfer(workspace: &Value) -> bool {
    workspace["boards"]
        .as_array()
        .is_some_and(|boards| boards.iter().any(board_needs_slide_transfer))
}

fn board_needs_stamp_transfer(board: &Value) -> bool {
    board["sketch"].as_array().is_some_and(|strokes| {
        strokes.iter().any(|stroke| {
            stroke.get("stamp").is_some()
                || stroke.get("spacing").is_some()
                || stroke["tip"].as_str() == Some("stamp")
        })
    })
}

fn workspace_needs_stamp_transfer(workspace: &Value) -> bool {
    workspace["boards"]
        .as_array()
        .is_some_and(|boards| boards.iter().any(board_needs_stamp_transfer))
}

fn board_needs_rich_transfer(board: &Value) -> bool {
    board.get("sketchLayers").is_some()
        || board["sketch"].as_array().is_some_and(|strokes| {
            strokes.iter().any(|stroke| {
                ["brush", "opacity", "pressure", "fill", "layer", "tip"]
                    .iter()
                    .any(|key| stroke.get(key).is_some())
            })
        })
        || board["notes"].as_array().is_some_and(|notes| {
            notes.iter().any(|note| {
                note["editorMode"].as_str() == Some("presentation")
                    || ["slides", "cardColor", "fontStyle", "exportFormat"]
                        .iter()
                        .any(|key| note.get(key).is_some())
            })
        })
}

fn workspace_needs_rich_transfer(workspace: &Value) -> bool {
    workspace["settings"]["defaultEditorMode"].as_str() == Some("presentation")
        || [
            "defaultExportFormat",
            "defaultNoteTemplate",
            "defaultNotePaperLines",
            "defaultCardColor",
        ]
        .iter()
        .any(|key| workspace["settings"].get(key).is_some())
        || workspace["boards"]
            .as_array()
            .is_some_and(|boards| boards.iter().any(board_needs_rich_transfer))
}

pub(super) fn validate_workspace_file(value: &Value) -> Checked<()> {
    let version = value["version"].as_u64();
    if value["app"].as_str() != Some("FNS")
        || value["format"].as_str() != Some(WORKSPACE_FORMAT)
        || !matches!(
            version,
            Some(WORKSPACE_V1 | WORKSPACE_V2 | WORKSPACE_V3 | WORKSPACE_V4 | WORKSPACE_V5 | WORKSPACE_V6 | WORKSPACE_V7 | WORKSPACE_V8)
        )
        || (matches!(version, Some(WORKSPACE_V1 | WORKSPACE_V2))
            && workspace_needs_rich_transfer(value))
        || (!matches!(version, Some(WORKSPACE_V4 | WORKSPACE_V5 | WORKSPACE_V6 | WORKSPACE_V7 | WORKSPACE_V8))
            && workspace_needs_stamp_transfer(value))
        || (!matches!(version, Some(WORKSPACE_V5 | WORKSPACE_V6 | WORKSPACE_V7 | WORKSPACE_V8)) && workspace_needs_slide_transfer(value))
        || (!matches!(version, Some(WORKSPACE_V6 | WORKSPACE_V7 | WORKSPACE_V8)) && workspace_has_canvas(value))
        || ((version == Some(WORKSPACE_V8)) != value["boards"].as_array().is_some_and(|boards| boards.iter().any(canvas_data::has_archives)))
        || (version != Some(WORKSPACE_V8) && ((version == Some(WORKSPACE_V7)) != value["boards"].as_array().is_some_and(|boards|boards.iter().any(|b|b.get("referenceLinks").is_some()))))
        || (version == Some(WORKSPACE_V1) && daily::contains_content(&value["days"]))
        || value.get("board").is_some()
        || value.get("notes").is_some()
    {
        return Err("Неизвестная версия рабочего пространства FNS".into());
    }
    validate(value)?;
    for board in rows(value,"boards",true,MAX_BOARDS)?{canvas_data::validate_portable_assets(board)?;}
    Ok(())
}

pub(super) fn validate_portable_export(value: &Value) -> Checked<()> {
    validate_workspace_file(value)?;
    let fields = value.as_object().ok_or("Неверная копия FNS")?;
    const PORTABLE_FIELDS: &[&str] = &[
        "app",
        "format",
        "version",
        "boards",
        "boardLinks",
        "settings",
        "theme",
        "planner",
        "days",
    ];
    if fields
        .keys()
        .any(|key| !PORTABLE_FIELDS.contains(&key.as_str()))
        || value["settings"].as_object().is_some_and(|settings| {
            settings
                .keys()
                .any(|key| !PORTABLE_SETTINGS.contains(&key.as_str()))
        })
    {
        return Err("Копия содержит настройки только для этого устройства".into());
    }
    if let Some(id) = value["settings"]["quickBoardId"].as_str()
        && !rows(value, "boards", true, MAX_BOARDS)?
            .iter()
            .any(|board| board["id"].as_str() == Some(id))
    {
        return Err("Доска быстрых заметок отсутствует в копии".into());
    }
    Ok(())
}

fn restore_settings(current: &mut Value, imported: Value) {
    if let Value::Object(source) = imported {
        let dest = &mut current["settings"];
        if dest.is_null() {
            *dest = Value::Object(serde_json::Map::new());
        }
        if let Some(settings) = dest.as_object_mut() {
            settings.retain(|key, _| !PORTABLE_SETTINGS.contains(&key.as_str()));
            settings.extend(
                source
                    .into_iter()
                    .filter(|(key, _)| PORTABLE_SETTINGS.contains(&key.as_str())),
            );
        }
    }
}

// Learning history belongs to this device; it is deliberately not in
// PORTABLE_SETTINGS. No note IDs, free text, or user content are needed.
fn valid_tour_progress(value: &Value) -> bool {
    fn chapter(value: &Value) -> Option<&str> {
        value.as_str().filter(|id| {
            matches!(
                *id,
                "start"
                    | "boards"
                    | "notes"
                    | "drawing"
                    | "slides"
                    | "planning"
                    | "browser"
                    | "files"
                    | "design"
                    | "assistant"
            )
        })
    }

    let Some(fields) = value.as_object() else {
        return false;
    };
    if fields.len() != 3 || !value["offered"].is_boolean() {
        return false;
    }
    let Some(done) = value["done"].as_array().filter(|list| list.len() <= 10) else {
        return false;
    };
    let mut ids = HashSet::new();
    if !done
        .iter()
        .all(|id| chapter(id).is_some_and(|id| ids.insert(id)))
    {
        return false;
    }
    match value.get("resume") {
        Some(Value::Null) => true,
        Some(Value::Object(fields)) if fields.len() == 2 => {
            fields.get("chapter").and_then(chapter).is_some()
                && matches!(fields.get("step").and_then(Value::as_u64), Some(0..=5))
        }
        _ => false,
    }
}

fn is_editor_mode(value: &Value) -> bool {
    matches!(value.as_str(), Some("document" | "presentation"))
}

fn is_export_format(value: &Value) -> bool {
    matches!(value.as_str(), Some("docx" | "pptx" | "pdf" | "txt" | "md"))
}

fn validate_note_slides(note: &Value) -> Checked<()> {
    let mut image_total = 0;
    for slide in rows(note, "slides", false, MAX_SLIDES)? {
        object(slide)?;
        if slide.as_object().is_none_or(|fields| {
            fields.keys().any(|key| {
                !matches!(
                    key.as_str(),
                    "title" | "body" | "layout" | "background" | "image"
                )
            })
        }) || slide["title"]
            .as_str()
            .is_none_or(|s| s.chars().count() > MAX_SLIDE_TITLE)
            || slide["body"]
                .as_str()
                .is_none_or(|s| s.chars().count() > MAX_SLIDE_BODY)
        {
            return Err("Неверное содержимое слайда FNS".into());
        }
        if let Some(layout) = slide.get("layout")
            && !matches!(
                layout.as_str(),
                Some("text" | "title" | "image-left" | "image-right")
            )
        {
            return Err("Неверный макет слайда FNS".into());
        }
        if let Some(background) = slide.get("background")
            && !background.as_str().is_some_and(|color| {
                color.len() == 7
                    && color.starts_with('#')
                    && color.as_bytes()[1..]
                        .iter()
                        .all(|&b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
        {
            return Err("Неверный фон слайда FNS".into());
        }
        if let Some(image) = slide.get("image") {
            let uri = image.as_str().ok_or("Неверное фото слайда FNS")?;
            image_total += uri.len();
            if image_total > MAX_NOTE_IMAGE_URIS || slide_image::jpeg_dimensions(uri).is_none() {
                return Err("Неверное или слишком большое фото слайда FNS".into());
            }
        }
    }
    Ok(())
}

pub(super) fn validate(data: &Value) -> Checked<()> {
    object(data)?;
    typed(data, &["settings", "theme"], Value::is_object)?;
    if let Some(settings) = data.get("settings").filter(|s| !s.is_null()) {
        object(settings)?;
        validate_font(settings)?;
        validate_hotkeys(&settings["hotkeys"])?;
        typed(settings, &["quickBoardId"], |v| {
            v.as_str().is_some_and(valid_id)
        })?;
        validate_assistant_profile(&settings["assistantProfile"])?;
        typed(settings, &["lang"], Value::is_string)?;
        typed(settings, &["defaultEditorMode"], is_editor_mode)?;
        typed(settings, &["defaultExportFormat"], is_export_format)?;
        typed(settings, &["defaultNoteTemplate"], |v| {
            matches!(
                v.as_str(),
                Some(
                    "purple"
                        | "paper"
                        | "night"
                        | "sunset"
                        | "forest"
                        | "ocean"
                        | "rose"
                        | "minimal"
                        | "vintage"
                )
            )
        })?;
        typed(settings, &["defaultNotePaperLines"], Value::is_boolean)?;
        typed(settings, &["defaultCardColor"], |v| {
            v.as_str().is_some_and(|s| {
                s.len() == 7
                    && s.starts_with('#')
                    && s.as_bytes()[1..].iter().all(|b| b.is_ascii_hexdigit())
            })
        })?;
        typed(settings, &["appOpacity", "bgOpacity"], geometry)?;
        if let Some(material) = settings.get("windowMaterial")
            && !matches!(material.as_str(), Some("solid" | "frosted"))
        {
            return Err("Неизвестный материал интерфейса FNS".into());
        }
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
                "showNotes",
                "showToday",
                "showCalendar",
                "navPinned",
                "glassTheme",
                "windowMaterialBackdrop",
                "cfufixEnabled",
                "cfufixSpeech",
                "cfufixTourDone",
            ],
            Value::is_boolean,
        )?;
        typed(settings, &["cfufixTourProgress"], valid_tour_progress)?;
        typed(settings, &["cfufixLastVisitDay"], valid_date)?;
        typed(settings, &["cfufixLastVariant"], |v| {
            matches!(v.as_u64(), Some(0..=2))
        })?;
        typed(settings, &["dailyMode"], |v| {
            matches!(v.as_str(), Some("day" | "week"))
        })?;
    }
    if let Some(theme) = data.get("theme").filter(|t| !t.is_null()) {
        object(theme)?;
        typed(theme, &["b1", "b2", "b3", "thread"], Value::is_string)?;
    }
    validate_planner(&data["planner"])?;
    daily::validate(&data["days"])?;
    let boards = rows(data, "boards", true, MAX_BOARDS)?;
    validate_graph(data, boards, "boardLinks")?;
    let mut total = 0;
    for board in boards {
        total += validate_board(board)?;
        if total > MAX_TOTAL {
            return Err("Превышено общее число заметок".into());
        }
    }
    Ok(())
}

// A single board goes through the same checks as a full workspace. Otherwise
// an apparently successful export can leave its owner with an unusable copy.
pub(super) fn validate_board_export(content: &Value) -> Checked<()> {
    let board = &content["board"];
    let versioned = content.get("format").is_some() || content.get("version").is_some();
    let valid_envelope = if versioned {
        let version = content["version"].as_u64();
        content["format"].as_str() == Some(BOARD_FORMAT)
            && matches!(version, Some(BOARD_V2 | BOARD_V3 | BOARD_V4 | BOARD_V5 | BOARD_V6 | BOARD_V7))
            && (matches!(version, Some(BOARD_V3 | BOARD_V4 | BOARD_V5 | BOARD_V6 | BOARD_V7)) || !board_needs_stamp_transfer(board))
            && (matches!(version, Some(BOARD_V4 | BOARD_V5 | BOARD_V6 | BOARD_V7)) || !board_needs_slide_transfer(board))
            && (matches!(version, Some(BOARD_V5 | BOARD_V6 | BOARD_V7)) || !canvas_data::present(board))
            && ((version == Some(BOARD_V7)) == canvas_data::has_archives(board))
            && (version == Some(BOARD_V7) || ((version == Some(BOARD_V6)) == board.get("referenceLinks").is_some()))
            && content.as_object().is_some_and(|fields| fields.len() == 4)
    } else {
        !canvas_data::present(board)
            && !board_needs_rich_transfer(board)
            && !board_needs_stamp_transfer(board)
            && content.as_object().is_some_and(|fields| fields.len() == 2)
    };
    if content["app"].as_str() != Some("FNS") || !valid_envelope {
        return Err("Не удалось подготовить доску.".into());
    }
    object(board)?;
    validate_board(board)?;
    canvas_data::validate_portable_assets(board)?;
    Ok(())
}

fn validate_board(board: &Value) -> Checked<usize> {
    validate_sketch(board)?;
    canvas_data::validate(board)?;
    typed(board, &["name"], Value::is_string)?;
    typed(board, &["x", "y"], geometry)?;
    typed(board, &["created", "updated"], Value::is_number)?;
    let notes = rows(board, "notes", true, MAX_NOTES)?;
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
        typed(note, &["cardColor"], |color| {
            color.as_str().is_some_and(|s| {
                s.len() == 7
                    && s.starts_with('#')
                    && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
            })
        })?;
        typed(note, &["editorMode"], is_editor_mode)?;
        typed(note, &["exportFormat"], is_export_format)?;
        validate_note_slides(note)?;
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
    Ok(notes.len())
}

// Keep in sync with assets/sketch.js. The renderer can ignore an invalid
// stroke while drawing a preview; it must never commit a partial import.
fn validate_sketch(board: &Value) -> Checked<()> {
    const MAX_STROKES: usize = 500;
    const MAX_POINTS: usize = 30_000;
    const MAX_STROKE_POINTS: usize = 1600;
    let int = |v: &Value, low, high| {
        v.as_f64()
            .is_some_and(|n| n.fract() == 0.0 && (low..=high).contains(&n))
    };
    let invalid = || "Повреждён рисунок на доске. Проверь файл FNS.".to_owned();
    let mut layer_ids = HashSet::new();
    if let Some(raw) = board.get("sketchLayers") {
        let layers = raw
            .as_array()
            .filter(|l| (1..=8).contains(&l.len()))
            .ok_or_else(invalid)?;
        for layer in layers {
            object(layer)?;
            let id = layer["id"]
                .as_f64()
                .filter(|&n| n.fract() == 0.0 && (0.0..=63.0).contains(&n))
                .ok_or_else(invalid)? as u8;
            let name = layer["name"].as_str().ok_or_else(invalid)?;
            if !layer_ids.insert(id)
                || !layer["visible"].is_boolean()
                || name.trim().is_empty()
                || name.chars().count() > 40
                || name.chars().any(|c| {
                    c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
            {
                return Err(invalid());
            }
        }
        if !layer_ids.contains(&0) {
            return Err(invalid());
        }
    } else {
        layer_ids.insert(0);
    }
    let mut total = 0;
    for stroke in rows(board, "sketch", false, MAX_STROKES)? {
        object(stroke)?;
        let points = rows(stroke, "points", true, MAX_STROKE_POINTS)?;
        total += points.len();
        let correct_count = match stroke["type"].as_str() {
            Some("pen") => !points.is_empty(),
            Some("line" | "rect" | "ellipse") => points.len() == 2,
            _ => false,
        };
        let kind = stroke["type"].as_str();
        let tip = stroke["tip"].as_str();
        let has_stamp = tip == Some("stamp");
        // "stamp" is a new tip (not an optional hint on an old tip), so
        // older builds also refuse to overwrite a newer on-device profile.
        let stamp_ok = if has_stamp {
            kind == Some("pen")
                && stamp_mask::valid(&stroke["stamp"])
                && stroke.get("spacing").is_none_or(stamp_mask::spacing)
        } else {
            stroke.get("stamp").is_none() && stroke.get("spacing").is_none()
        };
        let style_ok = stroke.get("layer").is_none_or(|v| {
            int(v, 0.0, 63.0) && v.as_f64().is_some_and(|n| layer_ids.contains(&(n as u8)))
        }) && stroke.get("opacity").is_none_or(|v| int(v, 10.0, 100.0))
            && stroke.get("tip").is_none_or(|v| {
                kind == Some("pen")
                    && matches!(v.as_str(), Some("round" | "flat" | "square" | "stamp"))
            })
            && stroke.get("brush").is_none_or(|v| {
                kind == Some("pen") && matches!(v.as_str(), Some("solid" | "marker" | "pencil"))
            })
            && stroke
                .get("fill")
                .is_none_or(|v| matches!(kind, Some("rect" | "ellipse")) && v.is_boolean())
            && stroke.get("pressure").is_none_or(|v| {
                kind == Some("pen")
                    && v.as_array().is_some_and(|samples| {
                        samples.len() == points.len() && samples.iter().all(|n| int(n, 0.0, 100.0))
                    })
            });
        if !correct_count
            || !style_ok
            || !stamp_ok
            || total > MAX_POINTS
            || !int(&stroke["width"], 1.0, 32.0)
            || !stroke["color"].as_str().is_some_and(|color| {
                color.len() == 7
                    && color.starts_with('#')
                    && color[1..].bytes().all(|c| c.is_ascii_hexdigit())
            })
            || !points.iter().all(|point| {
                point
                    .as_array()
                    .is_some_and(|pair| pair.len() == 2 && pair.iter().all(|n| int(n, 0.0, LIMIT)))
            })
        {
            return Err("Повреждён рисунок на доске. Проверь файл FNS.".into());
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

type Ids = HashMap<String, String>;

fn remap(parent: &mut Value, group: &str, edges: &str, prefix: &str, max: usize) -> Checked<Ids> {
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
    Ok(ids)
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

fn merge_planner(
    current: &mut Value,
    incoming: Value,
    boards: &Ids,
    notes: &HashMap<String, Ids>,
    prefix: &str,
) -> Checked<()> {
    let mut imported = incoming;
    let count = planner_items(&imported)?.len();
    if count == 0 {
        return Ok(());
    }
    let existing = planner_items(&current["planner"])?;
    if existing.len() + count > MAX_PLANNER {
        return Err("Слишком много напоминаний после импорта".into());
    }
    let used: HashSet<_> = existing
        .iter()
        .filter_map(|item| item["id"].as_str())
        .collect();
    let items = imported["items"]
        .as_array_mut()
        .ok_or("Нет напоминаний для импорта")?;
    for (i, item) in items.iter_mut().enumerate() {
        let new_id = (0..=used.len())
            .map(|n| format!("p{prefix}_{i}_{n}"))
            .find(|id| !used.contains(id.as_str()))
            .ok_or("Не удалось создать ID напоминания")?;
        let board = item["boardId"].as_str().and_then(|id| boards.get(id));
        let note = board
            .and_then(|id| notes.get(id))
            .and_then(|scoped| item["noteId"].as_str().and_then(|id| scoped.get(id)));
        item["noteId"] = json!(note);
        item["boardId"] = json!(board);
        item["id"] = Value::String(new_id);
        // Current-device alarms are left alone. A copied alarm or timer is a
        // reminder record, never an instruction to schedule an OS notification.
        item["enabled"] = Value::Bool(false);
    }
    if current["planner"].is_null() {
        current["planner"] = json!({"items":[]});
    }
    current["planner"]["items"]
        .as_array_mut()
        .ok_or("Повреждён список напоминаний")?
        .append(items);
    Ok(())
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
    let tagged = incoming.get("format").is_some() || incoming.get("version").is_some();
    let versioned_board = incoming["format"].as_str() == Some(BOARD_FORMAT);
    let versioned = tagged && !versioned_board;
    if versioned_board {
        validate_board_export(&incoming)?;
    } else if versioned {
        // Device-only behavior in an old or hand-edited backup is neither
        // restored nor allowed to make valid portable records inaccessible.
        if let Some(settings) = incoming.get_mut("settings").and_then(Value::as_object_mut) {
            settings.retain(|key, _| PORTABLE_SETTINGS.contains(&key.as_str()));
        }
        validate_workspace_file(&incoming)?;
    } else if workspace_has_canvas(&incoming)
        || canvas_data::present(incoming.get("board").unwrap_or(&incoming))
        || workspace_needs_rich_transfer(&incoming)
        || workspace_needs_stamp_transfer(&incoming)
        || board_needs_rich_transfer(incoming.get("board").unwrap_or(&incoming))
        || board_needs_stamp_transfer(incoming.get("board").unwrap_or(&incoming))
    {
        return Err("Неизвестная версия рабочего пространства FNS".into());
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
    let local_quick_board = current["settings"]["quickBoardId"]
        .as_str()
        .is_some_and(|id| {
            existing
                .iter()
                .any(|board| board["id"].as_str() == Some(id))
        });
    let fresh = existing.is_empty()
        && planner_items(&current["planner"])?.is_empty()
        && !daily::contains_content(&current["days"]);
    if (!versioned && boards.is_empty()) || existing.len() + boards.len() > MAX_BOARDS {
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
    let board_ids = remap(&mut incoming, "boards", "boardLinks", &prefix, MAX_BOARDS)?;
    let portable_quick_board = if versioned {
        incoming
            .get_mut("settings")
            .and_then(Value::as_object_mut)
            .and_then(|settings| settings.remove("quickBoardId"))
            .and_then(|source| source.as_str().and_then(|id| board_ids.get(id)).cloned())
    } else {
        None
    };
    let mut imported = incoming["boards"].take();
    let additions = imported.as_array_mut().ok_or("Нет досок")?;
    let mut total = 0;
    let mut note_ids = HashMap::new();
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
        if !(versioned && fresh && board["x"].is_number() && board["y"].is_number()) {
            board["x"] = json!(x + dx);
            board["y"] = json!(y + dy);
        }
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
        let scoped = remap(board, "notes", "links", &note_prefix, MAX_NOTES)?;
        canvas_data::remap(board,&scoped,&format!("c{stamp}_{i}"))?;
        if versioned {
            note_ids.insert(
                board["id"].as_str().ok_or("Нет ID доски")?.to_owned(),
                scoped,
            );
        }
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
    if versioned {
        merge_planner(
            &mut current,
            incoming["planner"].take(),
            &board_ids,
            &note_ids,
            &prefix,
        )?;
        if incoming["version"]
            .as_u64()
            .is_some_and(|version| version >= WORKSPACE_V2)
        {
            daily::merge(&mut current, incoming["days"].take())?;
        }
        if fresh {
            restore_settings(&mut current, incoming["settings"].take());
            if incoming["theme"].is_object() {
                current["theme"] = incoming["theme"].take();
            }
        }
        // Prefer a destination's linked inbox. If none exists, adopting the
        // remapped source board avoids creating a duplicate at first capture.
        if !local_quick_board && let Some(id) = portable_quick_board {
            current["settings"]["quickBoardId"] = Value::String(id);
        }
    }
    validate(&current)?;
    size_ok(&current)?;
    Ok(current)
}

#[cfg(test)]
#[path = "canvas_migration_tests.rs"]
mod canvas_migration_tests;
