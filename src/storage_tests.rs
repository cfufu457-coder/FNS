use super::*;
use serde_json::json;

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!(
            "fns-store-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn db() -> Value {
    json!({
        "settings":{"lang":"ru","transition":false,"cutsceneOn":false,"appOpacity":0},
        "theme":{"thread":"#c9707f"},
        "boards":[{
            "id":"home","name":"Работа 📌","x":90,"y":50,
            "notes":[{"id":"a","text":"Текст"},{"id":"b","text":"日本語"}],"links":[["a","b"]]
        }],
        "boardLinks":[]
    })
}

#[test]
fn one_writer_until_drop() {
    let dir = Temp::new();
    let first = Storage::open(&dir.0).unwrap();
    assert!(Storage::open(&dir.0).is_err());
    drop(first);
    assert!(Storage::open(&dir.0).is_ok());
}

#[test]
fn close_reopen_utf8_and_backup_do_not_roll_on_duplicate_save() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert!(store.save(db()).is_err());
    assert_eq!(store.load().unwrap(), None);
    store.save(db()).unwrap();
    assert!(!dir.0.join(PREVIOUS).exists());
    let mut next = db();
    next["boards"][0]["notes"][0]["html"] = json!("<p>снег ⛄</p>");
    store.save(next.clone()).unwrap();
    store.save(next.clone()).unwrap();
    drop(store);
    assert_eq!(
        serde_json::from_slice::<Value>(&fs::read(dir.0.join(PREVIOUS)).unwrap()).unwrap(),
        db()
    );
    assert_eq!(Storage::open(&dir.0).unwrap().load().unwrap(), Some(next));
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 3);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for filename in [LOCK, DATA, PREVIOUS] {
            assert_eq!(
                fs::metadata(dir.0.join(filename))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o077,
                0
            );
        }
    }
}

#[test]
fn corrupted_missing_and_malformed_primary_never_overwrite_existing_files() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    let prev = serde_json::to_vec(&db()).unwrap();
    fs::write(dir.0.join(PREVIOUS), &prev).unwrap();
    assert!(s.load().is_err());
    assert!(s.save(db()).is_err());
    assert!(!dir.0.join(DATA).exists());
    for corrupt in [
        "{",
        "null",
        r#"{"boards":"bad"}"#,
        r#"{"boards":[{"id":"z","notes":false}]}"#,
    ] {
        fs::write(dir.0.join(DATA), corrupt).unwrap();
        assert!(s.load().is_err());
        assert!(s.save(db()).is_err());
        assert_eq!(fs::read(dir.0.join(DATA)).unwrap(), corrupt.as_bytes());
        assert_eq!(fs::read(dir.0.join(PREVIOUS)).unwrap(), prev);
    }
}

#[test]
fn changed_underneath_same_length_is_not_overwritten() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    s.load().unwrap();
    s.save(db()).unwrap();
    let path = dir.0.join(DATA);
    let alternative = fs::read_to_string(&path).unwrap().replace("home", "test");
    fs::write(&path, &alternative).unwrap();
    assert!(s.save(db()).is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), alternative);
    assert!(!dir.0.join(PREVIOUS).exists());
}

#[test]
fn no_partial_save_when_backup_cannot_be_written() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    s.load().unwrap();
    s.save(db()).unwrap();
    fs::create_dir(dir.0.join(PREVIOUS)).unwrap();
    assert!(s.save(json!({"boards":[]})).is_err());
    assert_eq!(s.load().unwrap(), Some(db()));
}

#[test]
fn export_is_atomic_and_refuses_reserved_names_non_json_and_directories() {
    let dir = Temp::new();
    let path = dir.0.join("Моя доска.fns.json");
    export(&path, b"{}").unwrap();
    export(&path, br#"{"board":{"notes":[]}}"#).unwrap();
    assert_eq!(fs::read(&path).unwrap(), br#"{"board":{"notes":[]}}"#);
    for filename in [
        DATA,
        PREVIOUS,
        "WORKSPACE.JSON",
        "board",
        "photo.png",
        "F:alternate.json",
    ] {
        assert!(export(&dir.0.join(filename), b"{}").is_err());
    }
    fs::create_dir(dir.0.join("folder.json")).unwrap();
    assert!(export(&dir.0.join("folder.json"), b"{}").is_err());
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 2);
}

#[cfg(unix)]
#[test]
fn store_and_export_reject_symlink_targets() {
    use std::os::unix::fs::symlink;
    let dir = Temp::new();
    let original = dir.0.join("original.json");
    fs::write(&original, b"{}").unwrap();
    symlink(&original, dir.0.join("other.json")).unwrap();
    symlink(&original, dir.0.join(DATA)).unwrap();
    assert!(export(&dir.0.join("other.json"), b"X").is_err());
    let mut s = Storage::open(&dir.0).unwrap();
    assert!(s.load().is_err());
    assert!(s.save(db()).is_err());
    assert_eq!(fs::read(original).unwrap(), b"{}");
}

#[test]
fn legacy_export_reimport_preserves_html_marks_links_and_is_non_destructive() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    s.load().unwrap();
    s.save(db()).unwrap();
    let sample = json!({"app":"FNS","board":{
        "name":"Новая доска",
        "notes":[
            {"id":"a","html":"<b>Лето</b>","x":8800,"y":6800,"paperLines":false,"w":300,"h":400,
             "marks":[{"id":44,"fx":0.1,"fy":0.2,"c":"#0044ff"},{"id":55,"fx":0.8,"fy":0.8}],
             "markLinks":[[44,55]]},
            {"id":"b","text":"保持","imgs":[{"id":"z","src":"data:image/png;base64,abc="}]}
        ],"links":[["a","b"]]
    }});
    let merged = s
        .import(db(), sample, "Импорт".into(), 240.0, 360.0)
        .unwrap();
    assert_eq!(merged["boards"][0], db()["boards"][0]);
    let new = &merged["boards"][1];
    let a = &new["notes"][0];
    let b = &new["notes"][1];
    assert_ne!(new["id"], "home");
    assert_eq!(new["x"].as_f64(), Some(240.0));
    assert_eq!(new["y"].as_f64(), Some(360.0));
    assert_eq!(a["x"], 8800);
    assert_eq!(a["html"], "<b>Лето</b>");
    assert_eq!(a["paperLines"], false);
    assert_eq!(b["text"], "保持");
    assert_eq!(b["imgs"][0]["id"], "z");
    assert_ne!(a["id"], "a");
    assert_eq!(new["links"][0], json!([a["id"], b["id"]]));
    assert_eq!(
        a["markLinks"][0],
        json!([a["marks"][0]["id"], a["marks"][1]["id"]])
    );
    assert_eq!(s.load().unwrap(), Some(db()));
    s.save(merged.clone()).unwrap();
    assert_eq!(s.load().unwrap(), Some(merged));
}

#[test]
fn multiple_boards_remap_cross_links_and_keep_local_preferences() {
    let dir = Temp::new();
    let s = Storage::open(&dir.0).unwrap();
    let incoming = json!({"settings":{"lang":"de"},"theme":{"thread":"#000000"},
        "boards":[{"id":"home","x":100,"y":100,"notes":[{"id":90,"text":"a","paper_lines":true}]},
                    {"id":"away","x":445,"y":380,"notes":[]}],
        "board_links":[["home","away"]]
    });
    let merged = s
        .import(db(), incoming.clone(), "Резерв".into(), 800.0, 500.0)
        .unwrap();
    let a = &merged["boards"][1];
    let b = &merged["boards"][2];
    assert_eq!(a["name"], "Резерв");
    assert_eq!(a["notes"][0]["paperLines"], true);
    assert_eq!(merged["settings"], db()["settings"]);
    assert_eq!(merged["theme"], db()["theme"]);
    assert_eq!(merged["boardLinks"][0], json!([a["id"], b["id"]]));
    assert_eq!(b["x"].as_f64(), Some(1145.0));
    assert_eq!(b["y"].as_f64(), Some(780.0));
    let again = s
        .import(merged, incoming, "Резерв".into(), 100.0, 200.0)
        .unwrap();
    assert_eq!(again["boards"].as_array().unwrap().len(), 5);
    assert_ne!(again["boards"][1]["id"], again["boards"][3]["id"]);
}

#[test]
fn malformed_import_cannot_write_or_leak_preexisting_data() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    s.load().unwrap();
    s.save(db()).unwrap();
    for incoming in [
        json!({"app":"other","board":{"notes":[]}}),
        json!({"board":{"name":"A","notes":[]},"boards":[]}),
        json!({"notes":[{"id":1},{"id":"1"}]}),
        json!({"notes":[{"id":"a"}],"links":[["a","z"]]}),
        json!({"notes":[{"id":1}],"links":[[1,1]]}),
        json!({"notes":[{"id":1},{"id":2}],"links":[[1,2],[2,1]]}),
        json!({"notes":[{"id":"a","marks":[{"id":"z"}],"markLinks":[["z","y"]]}]}),
        json!({"notes":[{"id":5,"html":false}]}),
        json!({"notes":[{"id":"a","x":1e25}]}),
        json!({"notes":[{"id":"a","__proto__":{}}]}),
        json!({"boards":[{"id":"one","notes":[]},{"notes":[1]}]}),
        json!({"boards":[{"id":"one","notes":[]}],"boardLinks":[["one","lost"]]}),
        json!({"boards":[{"notes":[]}],"board_links":[],"boardLinks":[]}),
        json!({"notes":[{"marks":vec![json!({});2049]}]}),
    ] {
        assert!(
            s.import(db(), incoming.clone(), "".into(), 0.0, 0.0)
                .is_err(),
            "{incoming}"
        );
    }
    assert_eq!(s.load().unwrap(), Some(db()));
    assert!(!dir.0.join(PREVIOUS).exists());
}

#[test]
fn bare_board_and_missing_ids_gain_safe_scoped_identifiers() {
    let dir = Temp::new();
    let s = Storage::open(&dir.0).unwrap();
    let v = s
        .import(
            db(),
            json!({"notes":[{"text":"no id"},{"text":"foreign","id":"not CSS-safe"}]}),
            "Copy".into(),
            0.0,
            0.0,
        )
        .unwrap();
    let b = &v["boards"][1];
    assert_eq!(b["name"], "Copy");
    assert_eq!(b["notes"][0]["x"], 8000);
    assert_ne!(b["notes"][0]["id"], b["notes"][1]["id"]);
    assert!(!b["notes"][1]["id"].as_str().unwrap().contains(' '));
}

#[test]
fn overlimit_sparse_file_is_not_loaded_or_truncated() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    let path = dir.0.join(DATA);
    File::create(&path)
        .unwrap()
        .set_len(MAX_BYTES as u64 + 1)
        .unwrap();
    assert!(s.load().unwrap_err().contains("64 МиБ"));
    assert!(s.save(db()).is_err());
    assert_eq!(fs::metadata(path).unwrap().len(), MAX_BYTES as u64 + 1);
}

#[test]
fn workspace_appearing_after_first_launch_is_not_replaced() {
    let dir = Temp::new();
    let mut s = Storage::open(&dir.0).unwrap();
    assert!(s.load().unwrap().is_none());
    let path = dir.0.join(DATA);
    let restored = serde_json::to_vec(&db()).unwrap();
    fs::write(&path, &restored).unwrap();
    assert!(s.save(json!({"boards":[]})).is_err());
    assert_eq!(fs::read(path).unwrap(), restored);
}

#[test]
fn import_refuses_invalid_position_title_or_unreasonably_large_default() {
    let dir = Temp::new();
    let s = Storage::open(&dir.0).unwrap();
    for incoming in [
        json!({"name":{},"notes":[]}),
        json!({"x":1e300,"notes":[]}),
        json!({"y":"bad","notes":[]}),
        json!({"boards":[{"notes":[],"x":1e15}]}),
    ] {
        assert!(s.import(db(), incoming, "Copy".into(), 1.0, 0.0).is_err());
    }
    assert!(
        s.import(db(), json!({"notes":[]}), "x".repeat(1025), 1.0, 0.0)
            .is_err()
    );
}

const NEXT_DUE: u64 = 1_798_714_800_000;

fn portable() -> Value {
    json!({
        "app":"FNS","format":"fns-workspace","version":1,
        "boards":[
            {"id":"home","name":"Работа 📌","x":90,"y":50,
             "notes":[{"id":"a","text":"Текст"},{"id":"b","text":"日本語"}],"links":[["a","b"]]},
            {"id":"away","name":"Второе дело","x":980,"y":70,
             "notes":[{"id":"a","text":"Свой ID"}],"links":[]}
        ],
        "boardLinks":[["home","away"]],
        "settings":{"lang":"fr","fontChoice":"custom",
          "customFont":{"family":"Mon exemple","encoding":"woff2","data":"d09GMgAAABAAAAAA"}},
        "theme":{"thread":"#00aa88"},
        "planner":{"items":[
            {"id":"p1","kind":"deadline","label":"Сдать работу","dueAt":NEXT_DUE,
             "date":"2026-12-31","time":null,"enabled":true,"done":false,"boardId":"home","noteId":"a"},
            {"id":"p2","kind":"alarm","label":"Relire l'affaire","dueAt":NEXT_DUE,
             "date":"2026-12-31","time":"17:30","enabled":true,"done":false,"boardId":"away","noteId":"a"},
            {"id":"p3","kind":"timer","label":"Выполнено","dueAt":NEXT_DUE,
             "date":"2026-12-31","time":"17:30","enabled":false,"done":true,"boardId":null,"noteId":null}
        ]}
    })
}

#[test]
fn full_backup_moves_graph_layout_settings_font_and_disabled_reminders() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let original = portable();
    assert!(validate_export_workspace(&original).is_ok());
    let saved = dir.0.join("FNS-2026-12-15.fns-backup.json");
    export(&saved, &serde_json::to_vec(&original).unwrap()).unwrap();
    let decoded = serde_json::from_slice::<Value>(&fs::read(saved).unwrap()).unwrap();
    assert_eq!(decoded, original);
    let restored = store
        .import(
            json!({"boards":[],"boardLinks":[],"settings":{"lang":"ru"}}),
            decoded,
            "Импорт".into(),
            240.0,
            100.0,
        )
        .unwrap();
    assert_eq!(restored["settings"], original["settings"]);
    assert_eq!(restored["theme"], original["theme"]);
    assert_eq!(restored["boards"][0]["x"], 90);
    assert_eq!(restored["boards"][1]["x"], 980);
    for i in [0, 1] {
        assert_eq!(restored["planner"]["items"][i]["enabled"], false);
        assert_eq!(
            restored["planner"]["items"][i]["boardId"],
            restored["boards"][i]["id"]
        );
        assert_eq!(
            restored["planner"]["items"][i]["noteId"],
            restored["boards"][i]["notes"][0]["id"]
        );
        assert_eq!(restored["planner"]["items"][i]["dueAt"], NEXT_DUE);
    }
    assert_eq!(restored["planner"]["items"][2]["done"], true);
    assert_eq!(
        restored["boardLinks"][0],
        json!([restored["boards"][0]["id"], restored["boards"][1]["id"]])
    );
    assert_eq!(store.load().unwrap(), None);
    store.save(restored.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(restored));
}

#[test]
fn full_backup_merges_without_overwriting_local_preferences_or_live_alarm() {
    let dir = Temp::new();
    let store = Storage::open(&dir.0).unwrap();
    let mut base = db();
    let backup = portable();
    base["planner"] = json!({"items":[backup["planner"]["items"][0].clone()]});
    let merged = store
        .import(base.clone(), backup.clone(), "Copy".into(), 400.0, 430.0)
        .unwrap();
    assert_eq!(merged["settings"], base["settings"]);
    assert_eq!(merged["theme"], base["theme"]);
    assert_eq!(merged["boards"][0], base["boards"][0]);
    assert_eq!(merged["planner"]["items"][0], base["planner"]["items"][0]);
    assert_eq!(merged["planner"]["items"][1]["enabled"], false);
    assert_eq!(
        merged["planner"]["items"][1]["boardId"],
        merged["boards"][1]["id"]
    );
    assert_ne!(
        merged["planner"]["items"][1]["id"],
        base["planner"]["items"][0]["id"]
    );
    let reimport = store
        .import(merged, backup, "Copy 2".into(), 100.0, 0.0)
        .unwrap();
    let items = reimport["planner"]["items"].as_array().unwrap();
    assert!(items[0]["enabled"].as_bool().unwrap());
    assert!(items[1..].iter().all(|i| i["enabled"] == false));
    assert_ne!(items[1]["id"], items[4]["id"]);
}

#[test]
fn full_backup_can_copy_standalone_reminders_and_settings_without_boards() {
    let dir = Temp::new();
    let store = Storage::open(&dir.0).unwrap();
    let mut backup = portable();
    backup["boards"] = json!([]);
    backup["boardLinks"] = json!([]);
    let restored = store
        .import(json!({"boards":[]}), backup, "Импорт".into(), 0.0, 0.0)
        .unwrap();
    assert_eq!(restored["boards"], json!([]));
    let items = restored["planner"]["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    assert!(
        items
            .iter()
            .all(|i| i["boardId"].is_null() && i["noteId"].is_null() && i["enabled"] == false)
    );
}

#[test]
fn rejects_future_backup_format_and_bad_font_or_reminder_without_new_data() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert_eq!(store.load().unwrap(), None);
    for (field, invalid) in [
        ("/app", json!("another")),
        ("/version", json!(3)),
        ("/format", json!("before")),
        ("/planner/items/0/date", json!("2100-02-29")),
        ("/planner/items/1/time", Value::Null),
        ("/planner/items/0/time", json!("18:77")),
        ("/planner/items/2/dueAt", json!(3)),
        ("/planner/items/0/label", json!("  ")),
        ("/planner/items/0/enabled", json!("true")),
        ("/settings/fontChoice", json!("future-option")),
        ("/settings/customFont/data", json!("Invalid\r\n Base64!?")),
    ] {
        let mut bad = portable();
        *bad.pointer_mut(field).unwrap() = invalid;
        assert!(validate_export_workspace(&bad).is_err(), "{field}");
        assert!(
            store.import(db(), bad, "Copy".into(), 0.0, 0.0).is_err(),
            "{field}"
        );
        assert!(!dir.0.join(DATA).exists());
    }
}

#[test]
fn export_refuses_format_suffix_mismatch_and_keeps_existing_content() {
    let dir = Temp::new();
    let target = dir.0.join("First.pdf");
    export(&target, b"%PDF-1.4").unwrap();
    assert!(export(&target, b"{}").is_err());
    assert_eq!(fs::read(&target).unwrap(), b"%PDF-1.4");
    let docx = b"PK\x03\x04word/document.xml";
    let pptx = b"PK\x03\x04ppt/presentation.xml";
    assert!(export(&dir.0.join("First.docx"), docx).is_ok());
    assert!(export(&dir.0.join("First.pptx"), pptx).is_ok());
    assert!(export(&dir.0.join("Bad.docx"), pptx).is_err());
    assert!(export(&dir.0.join("Bad.pptx"), docx).is_err());
    assert!(export(&dir.0.join("First.txt"), "Импорт".as_bytes()).is_ok());
    assert!(export(&dir.0.join("First.md"), "Импорт".as_bytes()).is_ok());
    assert!(export(&dir.0.join("Bad.md"), &[0xff]).is_err());
}

const PIXEL: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2AxkAAAAASUVORK5CYII=";

fn day(title: &str, body: &str, photo: Value, done: bool) -> Value {
    json!({"title":title,"text":body,"image":photo,
           "checks":[{"id":"task","text":"Проверить улику","done":done}]})
}

#[test]
fn old_workspace_and_v1_backup_open_without_losing_boards_notes_links_or_local_choice() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let v21 = db();
    fs::write(dir.0.join(DATA), serde_json::to_vec(&v21).unwrap()).unwrap();
    assert_eq!(store.load().unwrap(), Some(v21.clone()));
    let legacy = portable();
    assert!(validate_export_workspace(&legacy).is_ok());
    let merged = store
        .import(v21.clone(), legacy, "Copy".into(), 200.0, 300.0)
        .unwrap();
    assert_eq!(merged["boards"][0], v21["boards"][0]);
    assert!(merged.get("days").is_none());
    store.save(merged.clone()).unwrap();
    drop(store);
    assert_eq!(Storage::open(&dir.0).unwrap().load().unwrap(), Some(merged));
    assert_eq!(
        serde_json::from_slice::<Value>(&fs::read(dir.0.join(PREVIOUS)).unwrap()).unwrap(),
        v21
    );
}

#[test]
fn portable_daily_keeps_conflicting_text_photos_and_checks_without_duplicating_same_copy() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let first = day("Мой день", "План\nи фото", json!(PIXEL), true);
    let source = day("День с телефона", "Другая запись", Value::Null, false);
    let mut alternate = day("Перед поездкой", "Не потерять!", json!(PIXEL), false);
    alternate["checks"][0]["id"] = json!("separate");
    let mut current = db();
    current["days"] = json!({"2026-12-15":first.clone()});
    let mut backup = portable();
    backup["version"] = json!(2);
    backup["days"] = json!({"2026-12-15":source.clone(),"2028-02-29":day("Високосный день","заметка",Value::Null,false)});
    backup["days"]["2026-12-15"]["alternates"] = json!([alternate.clone()]);
    assert!(validate_export_workspace(&backup).is_ok());
    let backup_path = dir.0.join("FNS-2026-12-15.fns-backup.json");
    export(&backup_path, &serde_json::to_vec(&backup).unwrap()).unwrap();
    let builtin = serde_json::from_slice::<Value>(&fs::read(backup_path).unwrap()).unwrap();
    let mut merged = store
        .import(current, builtin, "Copy".into(), 200.0, 300.0)
        .unwrap();
    let mut expected = first;
    expected["alternates"] = json!([source, alternate]);
    assert_eq!(merged["days"]["2026-12-15"], expected);
    assert_eq!(merged["days"]["2028-02-29"]["title"], "Високосный день");
    backup["days"]["2026-12-15"]["checks"][0]["id"] = json!("different-device-id");
    merged = store
        .import(merged, backup, "Copy 2".into(), 500.0, 600.0)
        .unwrap();
    assert_eq!(merged["days"]["2026-12-15"], expected);
    assert_eq!(store.load().unwrap(), None);
    store.save(merged.clone()).unwrap();
    drop(store);
    assert_eq!(Storage::open(&dir.0).unwrap().load().unwrap(), Some(merged));
}

#[test]
fn same_date_import_limit_rejects_all_changes_and_keeps_stored_profile() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let mut before = db();
    let mut crowded = day("Original", "Don't replace", json!(PIXEL), true);
    crowded["alternates"] = json!(
        (0..20)
            .map(|i| day(&format!("Copy {i}"), "", Value::Null, false))
            .collect::<Vec<_>>()
    );
    before["days"] = json!({"2026-12-15":crowded});
    store.load().unwrap();
    store.save(before.clone()).unwrap();
    let mut backup = portable();
    backup["version"] = json!(2);
    backup["days"] = json!({"2026-12-14":day("Valid import first","",Value::Null,false),
                           "2026-12-15":day("Exceeds copy count","",Value::Null,false)});
    assert!(
        store
            .import(before.clone(), backup, "Copy".into(), 0.0, 0.0)
            .is_err()
    );
    assert_eq!(store.load().unwrap(), Some(before));
    assert!(!dir.0.join(PREVIOUS).exists());
}

#[test]
fn backup_prefers_local_assistant_and_never_activates_imported_autostart() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let cfufix = json!({"name":"Абрикос 🦆","idle":PIXEL,"exit":null});
    let mut old = json!({"boards":[],"settings":{"lang":"ru",
      "cfufixEnabled":false,"cfufixSpeech":false,"cfufixTourDone":true,
      "cfufixLastVisitDay":"2026-12-15","cfufixLastVariant":2,"assistantProfile":cfufix}});
    store.load().unwrap();
    store.save(old.clone()).unwrap();
    // Portable fields may replace clean-profile defaults. Device-owned state
    // must not change even if another sender deliberately injects settings.
    let mut altered = portable();
    altered["settings"]["cfufixEnabled"] = json!(true);
    altered["settings"]["cfufixSpeech"] = json!(true);
    altered["settings"]["cfufixTourDone"] = json!(false);
    altered["settings"]["cfufixLastVisitDay"] = json!("1234-56-78");
    altered["settings"]["cfufixLastVariant"] = json!(0);
    altered["settings"]["assistantProfile"] =
        json!({"name":"Other person","idle":"https://example.invalid","exit":null});
    altered["settings"]["autoLaunch"] = json!(true);
    assert!(validate_export_workspace(&altered).is_err());
    let merged = store
        .import(old.clone(), altered, "Copy".into(), 0.0, 0.0)
        .unwrap();
    assert_eq!(merged["settings"]["lang"], "fr");
    for key in [
        "cfufixEnabled",
        "cfufixSpeech",
        "cfufixTourDone",
        "cfufixLastVisitDay",
        "cfufixLastVariant",
        "assistantProfile",
    ] {
        assert_eq!(merged["settings"][key], old["settings"][key], "{key}");
    }
    assert!(merged["settings"].get("autoLaunch").is_none());
    old["settings"]["assistantProfile"]["idle"] =
        json!("data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9IiIvPg==");
    assert!(store.save(old).is_err());
    assert_eq!(
        store.load().unwrap().unwrap()["settings"]["assistantProfile"],
        cfufix
    );
}

#[test]
fn nonempty_daily_only_destination_keeps_its_portable_preferences() {
    let dir = Temp::new();
    let store = Storage::open(&dir.0).unwrap();
    let current = json!({"boards":[],"days":{"2026-12-15":day("Local day","Text",Value::Null,false)},
        "settings":{"lang":"ru","dailyMode":"week","showToday":false}});
    let backup = portable();
    let restored = store
        .import(current.clone(), backup, "Copy".into(), 200.0, 200.0)
        .unwrap();
    assert_eq!(restored["settings"], current["settings"]);
    assert_eq!(restored["days"], current["days"]);
}

#[test]
fn malformed_day_sources_are_not_transferred_or_written() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    for invalid in [
        json!({"2026-02-29":day("Invalid date","",Value::Null,true)}),
        json!({"2000-01-01":day("Invalid media","",json!("data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9IiIvPg=="),false)}),
        json!({"2028-02-29":day("Invalid domain","",json!("https://example.invalid/image.png"),false)}),
        json!({"2100-02-29":day("Not leap","",Value::Null,false)}),
        json!({"2026-09-31":day("Bad month length","",Value::Null,false)}),
        json!({"__proto__":day("Not date","",Value::Null,true)}),
        json!({"2026-08-31":{"title":"Bad tasks","text":"","image":null,
            "checks":[{"id":"a","text":"Done?","done":0}]}}),
        json!({"2026-08-31":{"title":"Duplicate task","text":"","image":null,
            "checks":[{"id":"a","text":"First","done":true},{"id":"a","text":"Second","done":false}]}}),
        json!({"2026-08-31":{"title":"Recursive","text":"","image":null,"checks":[],
            "alternates":[{"title":"Another","text":"Unsafe nesting","image":null,"checks":[],"alternates":[]}]}}),
    ] {
        let mut backup = portable();
        backup["version"] = json!(2);
        backup["days"] = invalid;
        assert!(validate_export_workspace(&backup).is_err());
        assert!(store.import(db(), backup, "Copy".into(), 0.0, 0.0).is_err());
    }
    let mut downgraded = portable(); // v1 deliberately mislabelled to protect from silent field loss.
    downgraded["days"] = json!({"2026-12-15":day("Do not drop","",Value::Null,true)});
    assert!(validate_export_workspace(&downgraded).is_err());
    assert!(store.load().unwrap().is_none());
}
