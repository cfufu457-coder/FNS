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
    assert_eq!(Storage::open(&dir.0).err().as_deref(), Some(BUSY));
    drop(first);
    assert!(Storage::open(&dir.0).is_ok());
}

#[test]
fn existing_lock_file_and_busy_session_leave_workspace_bytes_intact() {
    let dir = Temp::new();
    let (data, previous) = (dir.0.join(DATA), dir.0.join(PREVIOUS));
    let first = serde_json::to_vec(&db()).unwrap();
    let second = b"{\"boards\":[]}";
    fs::write(&previous, second).unwrap();
    fs::write(&data, &first).unwrap();
    fs::write(dir.0.join(LOCK), b"").unwrap(); // File left by a closed session.
    let mut session = Storage::open(&dir.0).unwrap();
    assert_eq!(session.load().unwrap(), Some(db()));
    assert_eq!(Storage::open(&dir.0).err().as_deref(), Some(BUSY));
    drop(session);
    assert_eq!(Storage::open(&dir.0).unwrap().load().unwrap(), Some(db()));
    assert_eq!(fs::read(data).unwrap(), first);
    assert_eq!(fs::read(previous).unwrap(), second);
}

#[cfg(unix)]
#[test]
fn a_replaced_lock_cannot_leave_two_active_writers() {
    let dir = Temp::new();
    let mut stale = Storage::open(&dir.0).unwrap();
    stale.load().unwrap();
    stale.save(db()).unwrap();
    // A folder synchronizer can replace the lock even though its old inode
    // is still locked. The original owner must not write through the new path.
    fs::rename(dir.0.join(LOCK), dir.0.join("old.lock")).unwrap();
    let mut current = Storage::open(&dir.0).unwrap();
    assert_eq!(current.load().unwrap(), Some(db()));
    assert!(stale.save(json!({"boards":[]})).is_err());
    assert!(stale.load().is_err());
    assert!(!dir.0.join(PREVIOUS).exists());
    assert_eq!(current.load().unwrap(), Some(db()));
    current.save(json!({"boards":[]})).unwrap();
}

#[cfg(unix)]
#[test]
fn readonly_files_are_not_replaced_via_a_writable_parent() {
    use std::os::unix::fs::PermissionsExt;
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    store.save(db()).unwrap();
    let path = dir.0.join(DATA);
    fs::set_permissions(&path, fs::Permissions::from_mode(0o400)).unwrap();
    assert!(store.save(json!({"boards":[]})).is_err());
    assert_eq!(store.load().unwrap(), Some(db()));
    assert!(!dir.0.join(PREVIOUS).exists());
    let export_path = dir.0.join("old.fns.json");
    fs::write(&export_path, b"original").unwrap();
    fs::set_permissions(&export_path, fs::Permissions::from_mode(0o400)).unwrap();
    assert!(export(&export_path, b"{}").is_err());
    assert_eq!(fs::read(&export_path).unwrap(), b"original");
}

#[test]
fn drawings_survive_full_and_single_board_transfers_and_reopen() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    let mut profile = db();
    let sketch = json!([
        {"type":"pen","width":1,"color":"#12AB34","points":[[0,10000000]]},
        {"type":"line","width":32,"color":"#abc123","points":[[1,2],[3,4]]},
        {"type":"ellipse","width":3.0,"color":"#666666","points":[[0.0,0],[4,2]]},
        {"type":"rect","width":8,"color":"#012ABC","points":[[11,0],[0,9]]}
    ]);
    profile["boards"][0]["sketch"] = sketch.clone();
    let full = json!({
        "app":"FNS","format":"fns-workspace","version":1,
        "boards":profile["boards"],"boardLinks":[]
    });
    validate_export_workspace(&full).unwrap();
    let single = json!({"app":"FNS","board":profile["boards"][0]});
    for data in [full, single] {
        profile = store
            .import(profile, data, "Доска".into(), 40.0, 30.0)
            .unwrap();
        store.save(profile.clone()).unwrap();
    }
    drop(store);
    let saved = Storage::open(&dir.0).unwrap().load().unwrap().unwrap();
    assert_eq!(saved["boards"].as_array().unwrap().len(), 3);
    for board in saved["boards"].as_array().unwrap() {
        assert_eq!(board["sketch"], sketch);
        assert_eq!(
            board["links"],
            json!([[board["notes"][0]["id"], board["notes"][1]["id"]]])
        );
    }
}

#[test]
fn brush_and_layer_metadata_survives_and_bad_references_fail() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    let mut workspace = db();
    let layers =
        json!([{"id":0,"name":"Base","visible":true},{"id":1,"name":"Ink","visible":false}]);
    let stroke = json!({"type":"pen","width":4,"color":"#123456","points":[[12,34],[15,39]],
        "brush":"pencil","opacity":72,"pressure":[0,100],"layer":1});
    workspace["boards"][0]["sketchLayers"] = layers.clone();
    workspace["boards"][0]["sketch"] = json!([stroke]);
    store.save(workspace.clone()).unwrap();
    assert_eq!(
        store.load().unwrap().unwrap()["boards"][0]["sketchLayers"],
        layers
    );
    assert_eq!(
        store.load().unwrap().unwrap()["boards"][0]["sketch"],
        json!([stroke])
    );
    for (field, bad) in [
        ("layer", json!(2)),
        ("brush", json!("external")),
        ("opacity", json!(111)),
        ("pressure", json!([101, 2])),
        ("pressure", json!([10])),
        ("fill", json!(true)),
    ] {
        let mut bad_workspace = workspace.clone();
        bad_workspace["boards"][0]["sketch"][0][field] = bad;
        assert!(store.save(bad_workspace).is_err(), "{field}");
    }
    let mut bad_workspace = workspace;
    bad_workspace["boards"][0]["sketchLayers"][1]["id"] = json!(0);
    assert!(store.save(bad_workspace).is_err());
}

#[test]
fn incomplete_drawings_are_never_silently_truncated_or_saved() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    store.save(db()).unwrap();
    let valid = json!({"type":"pen","width":1,"color":"#123456","points":[[0,0]]});
    for (field, bad) in [
        ("type", json!("brush")),
        ("width", json!(0)),
        ("width", json!(1.5)),
        ("width", json!(33)),
        ("color", json!("#abcdef0")),
        ("color", json!("#abcdef\n")),
        ("points", json!([])),
        ("points", json!([[0, 1.1]])),
        ("points", json!([[0, -1]])),
        ("points", json!([[0, 10000001]])),
        ("points", json!([[0, 1, 2]])),
        ("type", json!("line")),
        ("type", json!("rect")),
        ("type", json!("ellipse")),
    ] {
        let mut stroke = valid.clone();
        stroke[field] = bad;
        let mut invalid = db();
        invalid["boards"][0]["sketch"] = json!([valid, stroke]);
        let single = json!({"app":"FNS","board":invalid["boards"][0]});
        assert!(
            store
                .import(db(), single, "Доска".into(), 1.0, 2.0)
                .is_err(),
            "{stroke}"
        );
        assert!(store.save(invalid).is_err(), "{stroke}");
    }
    assert_eq!(store.load().unwrap(), Some(db()));
    assert!(!dir.0.join(PREVIOUS).exists());
}

#[test]
fn drawing_limits_match_the_renderer_per_board() {
    let mut profile = db();
    let pen = |n| json!({"type":"pen","width":1,"color":"#b3a858","points":vec![[1,2];n]});
    for (strokes, points, valid) in [
        (500, 1, true),
        (501, 1, false),
        (1, 1600, true),
        (1, 1601, false),
        (20, 1500, true),
        (20, 1501, false),
    ] {
        profile["boards"][0]["sketch"] = json!(vec![pen(points); strokes]);
        assert_eq!(
            migration::validate(&profile).is_ok(),
            valid,
            "{strokes} strokes × {points} points"
        );
    }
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
fn sync_replacement_after_staging_cancels_the_commit_and_removes_temp() {
    for existing in [false, true] {
        let dir = Temp::new();
        let mut store = Storage::open(&dir.0).unwrap();
        store.load().unwrap();
        if existing {
            store.save(db()).unwrap();
        }
        let path = dir.0.join(DATA);
        let mut external = db();
        external["boards"][0]["id"] = json!("edit"); // same byte length as "home"
        let bytes = serde_json::to_vec(&external).unwrap();
        store.verify_baseline().unwrap();
        let commit = write_atomic_if(&path, br#"{"boards":[]}"#, || {
            // Same late check used by save(): deterministic interleaving
            // after all bytes reach disk, without timing-dependent sleeps.
            let other = dir.0.join("sync.json");
            fs::write(&other, &bytes).unwrap();
            fs::rename(&other, &path).unwrap();
            store.verify_baseline()
        });
        assert!(commit.is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
        assert!(store.save(db()).is_err());
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 2); // lock and primary only
        assert_eq!(store.load().unwrap(), Some(external));
    }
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
        ("/version", json!(6)),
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
    assert!(export(&dir.0.join("Deprecated.fns-brush"), b"{}").is_err());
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
fn tutorial_progress_is_bounded_and_device_local() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let progress = json!({"offered":true,"done":["start","boards"],
        "resume":{"chapter":"design","step":5}});
    let mut workspace = json!({"boards":[],"settings":{"lang":"ru",
        "cfufixTourProgress":progress}});
    store.load().unwrap();
    store.save(workspace.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(workspace.clone()));

    let mut backup = portable();
    backup["settings"]["cfufixTourProgress"] =
        json!({"offered":false,"done":["notes"],"resume":null});
    assert!(validate_export_workspace(&backup).is_err());
    let restored = store
        .import(workspace.clone(), backup, "Copy".into(), 0.0, 0.0)
        .unwrap();
    assert_eq!(restored["settings"]["lang"], "fr");
    assert_eq!(restored["settings"]["cfufixTourProgress"], progress);
    for invalid in [
        json!({"offered":true,"done":["start","start"],"resume":null}),
        json!({"offered":true,"done":["missing"],"resume":null}),
        json!({"offered":true,"done":[],"resume":{"chapter":"browser","step":6}}),
        json!({"offered":true,"done":[],"resume":{"unknown":"browser","step":0}}),
        json!({"offered":true,"done":[],"resume":{"chapter":"browser","step":0},"note":"text"}),
    ] {
        workspace["settings"]["cfufixTourProgress"] = invalid;
        assert!(store.save(workspace.clone()).is_err());
        assert_eq!(
            store.load().unwrap().unwrap()["settings"]["cfufixTourProgress"],
            progress
        );
    }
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

fn capture_backup() -> Value {
    json!({
        "app":"FNS","format":"fns-workspace","version":1,
        "boards":[{"id":"capture","name":"Быстрые заметки","x":90,"y":50,
          "notes":[{"id":"note-one","x":8000,"y":8000,"html":"Улика &lt;сохранена&gt;<br>Новая строка",
                    "text":"Улика <сохранена>\nНовая строка"}],"links":[]}],
        "boardLinks":[],
        "settings":{"lang":"ru","quickBoardId":"capture",
            "hotkeys":{"quickNote":"Ctrl+Alt+Digit1","today":null,"browser":"Ctrl+Alt+KeyT"}}
    })
}

#[test]
fn hotkey_bindings_validate_including_inherited_defaults_and_explicit_null() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let backup = capture_backup();
    let sample = backup["settings"]["hotkeys"].clone();
    assert!(validate_export_workspace(&backup).is_ok());
    store.load().unwrap();
    let before = json!({"boards":[],"settings":{"hotkeys":sample}});
    store.save(before.clone()).unwrap();

    for hotkeys in [
        json!({"quickNote":"Ctrl+Alt+KeyF"}),
        json!({"quickNote":"Ctrl+Alt+KeyZ"}),
        json!({"quickNote":"Ctrl+Shift+Digit0"}),
        json!({"quickNote":"Ctrl+Alt+Shift+KeyX","browser":"Ctrl+Alt+Shift+KeyX"}),
        json!({"quickNote":"Ctrl+Alt+Digit0","search":"Ctrl+Alt+Digit0"}),
        json!({"browser":"Ctrl+Shift+KeyN"}),
        json!({"browser":"Ctrl+Alt+KeyO\n"}),
        json!({"today":true}),
        json!({"newBoard":"Alt+KeyB"}),
        json!({"newBoard":"Ctrl+Alt+Digit12"}),
        json!({"quickNote":"Ctrl+Alt+KeyЯ"}),
        json!({"search":"Ctrl+Alt+Escape"}),
        json!({"--user-data-dir":null}),
        json!({"__proto__":{"browser":"Ctrl+Alt+Digit0"}}),
        json!(["Ctrl+Alt+KeyN"]),
    ] {
        let mut bad = before.clone();
        bad["settings"]["hotkeys"] = hotkeys;
        assert!(store.save(bad).is_err());
    }
    assert_eq!(store.load().unwrap(), Some(before.clone()));
    assert!(!dir.0.join(PREVIOUS).exists());
    let mut extended = before;
    extended["settings"]["hotkeys"] = json!({
        "quickNote":"Ctrl+Shift+Digit4","browser":"Ctrl+Alt+Shift+KeyZ",
        "search":"Ctrl+Alt+Shift+Digit0"
    });
    store.save(extended.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(extended));
}

#[test]
fn capture_backup_remaps_target_and_preserves_saved_content_after_restart() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    let source = capture_backup();
    let backup = dir.0.join("FNS.fns-backup.json");
    export(&backup, &serde_json::to_vec(&source).unwrap()).unwrap();
    let decoded = serde_json::from_slice::<Value>(&fs::read(backup).unwrap()).unwrap();
    let fresh = store
        .import(
            json!({"boards":[],"settings":{"cfufixEnabled":false}}),
            decoded,
            "Copy".into(),
            100.0,
            100.0,
        )
        .unwrap();
    assert_eq!(fresh["settings"]["cfufixEnabled"], false);
    assert_eq!(fresh["settings"]["quickBoardId"], fresh["boards"][0]["id"]);
    assert_ne!(fresh["settings"]["quickBoardId"], "capture");
    assert_eq!(fresh["settings"]["hotkeys"], source["settings"]["hotkeys"]);
    assert_eq!(
        fresh["boards"][0]["notes"][0]["html"],
        source["boards"][0]["notes"][0]["html"]
    );
    assert_eq!(
        fresh["boards"][0]["notes"][0]["text"],
        source["boards"][0]["notes"][0]["text"]
    );
    store.load().unwrap();
    store.save(fresh.clone()).unwrap();
    // An ACK lost/retried must not create another board or note.
    store.save(fresh.clone()).unwrap();
    assert!(!dir.0.join(PREVIOUS).exists());
    drop(store);
    assert_eq!(Storage::open(&dir.0).unwrap().load().unwrap(), Some(fresh));
}

#[test]
fn occupied_profile_preserves_its_keys_and_inbox_adopts_source_only_when_unbound() {
    let dir = Temp::new();
    let store = Storage::open(&dir.0).unwrap();
    let mut occupied = db();
    occupied["settings"]["hotkeys"] = json!({"quickNote":null,"browser":"Ctrl+Alt+Digit8"});
    occupied["settings"]["quickBoardId"] = json!("home");
    let merged = store
        .import(
            occupied.clone(),
            capture_backup(),
            "Copy".into(),
            100.0,
            100.0,
        )
        .unwrap();
    assert_eq!(merged["settings"], occupied["settings"]);
    // A deleted target must be ignored, not recreated under an old ID.
    occupied["settings"]["quickBoardId"] = json!("deleted-board");
    let merged = store
        .import(
            occupied.clone(),
            capture_backup(),
            "Copy".into(),
            100.0,
            100.0,
        )
        .unwrap();
    assert_eq!(
        merged["settings"]["hotkeys"],
        occupied["settings"]["hotkeys"]
    );
    assert_eq!(
        merged["settings"]["quickBoardId"],
        merged["boards"][1]["id"]
    );
    let again = store
        .import(
            merged.clone(),
            capture_backup(),
            "Another copy".into(),
            100.0,
            100.0,
        )
        .unwrap();
    assert_eq!(
        again["settings"]["quickBoardId"],
        merged["settings"]["quickBoardId"]
    );
}

#[test]
fn malformed_shortcuts_or_transient_drafts_never_leak_into_a_backup() {
    let dir = Temp::new();
    let store = Storage::open(&dir.0).unwrap();
    let mut dangling = capture_backup();
    dangling["settings"]["quickBoardId"] = json!("old-or-removed");
    assert!(validate_export_workspace(&dangling).is_err());
    let restored = store
        .import(json!({"boards":[]}), dangling, "Copy".into(), 100.0, 100.0)
        .unwrap();
    assert!(restored["settings"].get("quickBoardId").is_none());
    let mut edited = capture_backup();
    edited["settings"]["quickDraft"] = json!("не отправленная черновая строка");
    edited["settings"]["globalHotkey"] = json!(true);
    assert!(validate_export_workspace(&edited).is_err());
    let restored = store
        .import(json!({"boards":[]}), edited, "Copy".into(), 100.0, 100.0)
        .unwrap();
    assert!(restored["settings"].get("quickDraft").is_none());
    assert!(restored["settings"].get("globalHotkey").is_none());
    let mut invalid = capture_backup();
    invalid["settings"]["hotkeys"] = json!({"quickNote":"Ctrl+Alt+KeyF"});
    assert!(
        store
            .import(json!({"boards":[]}), invalid, "Copy".into(), 100.0, 100.0)
            .is_err()
    );
}

#[test]
fn rich_transfers_keep_inactive_slides_settings_and_days() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    let mut backup = portable();
    backup["version"] = json!(3);
    backup["settings"]["defaultEditorMode"] = json!("presentation");
    backup["settings"]["defaultExportFormat"] = json!("pdf");
    backup["settings"]["defaultNoteTemplate"] = json!("paper");
    backup["settings"]["defaultNotePaperLines"] = json!(false);
    backup["settings"]["defaultCardColor"] = json!("#6bc8ff");
    backup["days"] = json!({"2026-12-15":day("Day","notes",Value::Null,false)});
    let original = &mut backup["boards"][0]["notes"][0];
    original["html"] = json!("<p><b>Original document</b></p>");
    original["editorMode"] = json!("document");
    original["exportFormat"] = json!("docx");
    original["slides"] = json!([{"title":"隠れたスライド", "body":"<literal text> 🎞️"}]);
    let original = original.clone();
    assert!(validate_export_workspace(&backup).is_ok());
    let mut downgraded = backup.clone();
    downgraded["version"] = json!(2);
    assert!(validate_export_workspace(&downgraded).is_err());
    assert!(
        store
            .import(json!({"boards":[]}), downgraded, "Copy".into(), 0.0, 0.0)
            .is_err()
    );
    let merged = store
        .import(
            json!({"boards":[]}),
            backup.clone(),
            "Copy".into(),
            0.0,
            0.0,
        )
        .unwrap();
    assert_eq!(merged["days"], backup["days"]);
    for key in [
        "defaultEditorMode",
        "defaultExportFormat",
        "defaultNoteTemplate",
        "defaultNotePaperLines",
        "defaultCardColor",
    ] {
        assert_eq!(merged["settings"][key], backup["settings"][key]);
    }
    for key in ["html", "editorMode", "exportFormat", "slides"] {
        assert_eq!(merged["boards"][0]["notes"][0][key], original[key]);
    }
    store.save(merged.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(merged));

    let board = json!({"app":"FNS","format":"fns-board","version":2,"board":backup["boards"][0]});
    assert!(validate_export_board(&board).is_ok());
    let untagged = json!({"app":"FNS","board":board["board"]});
    assert!(validate_export_board(&untagged).is_err());
    assert!(
        store
            .import(json!({"boards":[]}), untagged, "Board".into(), 0.0, 0.0)
            .is_err()
    );
    let copied = store
        .import(
            json!({"boards":[]}),
            board.clone(),
            "Board".into(),
            0.0,
            0.0,
        )
        .unwrap();
    assert_eq!(
        copied["boards"][0]["notes"][0]["slides"],
        original["slides"]
    );
    assert!(copied["settings"].is_null());
    let mut malformed = board;
    malformed["board"]["notes"][0]["slides"][0]["title"] = json!("🧪".repeat(161));
    assert!(validate_export_board(&malformed).is_err());
}

fn slide_test_jpeg(width: u32, height: u32, padded: bool) -> String {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use image::{ExtendedColorType, codecs::jpeg::JpegEncoder};

    let mut buffer = Vec::new();
    JpegEncoder::new(&mut buffer)
        .encode(
            &vec![128; (width * height) as usize],
            width,
            height,
            ExtendedColorType::L8,
        )
        .unwrap();
    if padded {
        // A genuine JPEG with legal comment segments close to the URI cap.
        // No embedded binary test artifact or third-party image is needed.
        let mut segments = Vec::new();
        for len in [60_000u16, 60_000, 28_000] {
            segments.extend_from_slice(&[0xff, 0xfe]);
            segments.extend_from_slice(&len.to_be_bytes());
            segments.resize(segments.len() + usize::from(len) - 2, b'x');
        }
        buffer.splice(2..2, segments);
    }
    format!("data:image/jpeg;base64,{}", STANDARD.encode(buffer))
}

#[test]
fn styled_slides_round_trip_through_workspace_board_and_note_without_losing_document_or_stamp() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert_eq!(store.load().unwrap(), None);
    let mut backup = portable();
    backup["version"] = json!(5);
    let slides = json!([
        {"title":"Привет", "body":"literal <tag> 😀", "layout":"image-right",
         "background":"#0102ab", "image":slide_test_jpeg(960,4,false)},
        {"title":"日本語", "body":"hidden text remains", "layout":"title"},
        {"title":"Plain", "body":""}
    ]);
    let note = &mut backup["boards"][0]["notes"][0];
    note["html"] = json!("<p>Independent editable document</p>");
    note["editorMode"] = json!("document");
    note["slides"] = slides.clone();
    let note = note.clone();
    let stamp = json!({"type":"pen","tip":"stamp","brush":"pencil","width":27,"color":"#125588",
        "opacity":65,"pressure":[15,85],"spacing":45,"layer":0,
        "points":[[12,34],[100,110]],"stamp":{"w":2,"h":3,"a":"QIB//3AA"}});
    backup["boards"][0]["sketchLayers"] = json!([{"id":0,"name":"INK","visible":true}]);
    backup["boards"][0]["sketch"] = json!([stamp]);
    let board = json!({"app":"FNS","format":"fns-board","version":4,"board":backup["boards"][0]});
    assert!(validate_export_workspace(&backup).is_ok());
    assert!(validate_export_board(&board).is_ok());
    for (good, old_version, workspace) in [(&backup, 4, true), (&board, 3, false)] {
        let restored = store
            .import(json!({"boards":[]}), good.clone(), "Copy".into(), 0.0, 0.0)
            .unwrap();
        let restored_note = &restored["boards"][0]["notes"][0];
        assert_eq!(restored_note["slides"], slides);
        assert_eq!(restored_note["html"], note["html"]);
        assert_eq!(
            restored["boards"][0]["sketch"],
            backup["boards"][0]["sketch"]
        );
        store.save(restored.clone()).unwrap();
        assert_eq!(store.load().unwrap(), Some(restored.clone()));

        let mut old = good.clone();
        old["version"] = json!(old_version);
        assert!(
            if workspace {
                validate_export_workspace(&old)
            } else {
                validate_export_board(&old)
            }
            .is_err()
        );
        assert!(
            store
                .import(restored, old, "Rejected".into(), 0.0, 0.0)
                .is_err()
        );
    }
    let mut unit = json!({"app":"FNS","format":"fns-note","version":2,"note":note});
    let original = unit.clone();
    validate_export_note(&mut unit).unwrap();
    assert_eq!(unit, original);
    unit["version"] = json!(1);
    assert!(validate_export_note(&mut unit).is_err());
    unit["note"]["slides"] = json!([{"title":"Plain","body":""}]);
    assert!(validate_export_note(&mut unit).is_ok());
}

#[test]
fn invalid_slide_appearance_or_photos_leave_current_workspace_intact() {
    use base64::{Engine, engine::general_purpose::STANDARD};

    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    store.load().unwrap();
    let current = db();
    store.save(current.clone()).unwrap();
    let saved = fs::read(dir.0.join(DATA)).unwrap();
    let uri = slide_test_jpeg(16, 8, false);
    let mut bytes = STANDARD.decode(uri.split_once(',').unwrap().1).unwrap();
    bytes.extend_from_slice(&[0xff, 0xd9]); // JPEG with a second trailing end marker.
    for pair in [
        ("layout", json!("script")),
        ("background", json!("url(https://offline.invalid/)")),
        ("background", json!("#FF33AA")),
        ("background", json!("#ffffff\n")),
        ("image", Value::Null),
        ("image", json!("https://offline.invalid/photo.jpg")),
        ("image", json!(uri.replace("jpeg", "svg+xml"))),
        ("image", json!(format!("{uri}\n"))),
        ("image", json!(slide_test_jpeg(961, 4, false))),
        ("image", json!(slide_test_jpeg(4, 961, false))),
        (
            "image",
            json!(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes))),
        ),
        (
            "image",
            json!(format!("data:image/jpeg;base64,{}", "A".repeat(200_000))),
        ),
        ("future", json!(true)),
        ("__proto__", json!({})),
    ] {
        let mut backup = portable();
        backup["version"] = json!(5);
        let mut slide = json!({"title":"Not applied","body":""});
        slide[pair.0] = pair.1;
        backup["boards"][0]["notes"][0]["slides"] = json!([slide]);
        assert!(validate_export_workspace(&backup).is_err(), "{}", pair.0);
        assert!(
            store
                .import(current.clone(), backup, "Bad".into(), 0.0, 0.0)
                .is_err()
        );
        assert_eq!(fs::read(dir.0.join(DATA)).unwrap(), saved);
    }
    let photo = slide_test_jpeg(16, 8, true);
    assert!(photo.len() > 185_000 && photo.len() <= 200_000);
    let row = json!({"title":"Within individual limit","body":"","image":photo});
    let mut note = json!({"app":"FNS","format":"fns-note","version":2,
                          "note":{"id":"a","slides":vec![row.clone();10]}});
    assert!(validate_export_note(&mut note).is_ok());
    note["note"]["slides"].as_array_mut().unwrap().push(row);
    assert!(validate_export_note(&mut note).is_err());
    assert_eq!(store.load().unwrap(), Some(current));
}

// The current app can recover its own stamp, and a downgraded backup never
// presents itself as a lossy "successful" import.
#[test]
fn stamp_transfer_keeps_exact_alpha_rich_notes_and_daily_in_v4() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert_eq!(store.load().unwrap(), None);
    let mut backup = portable();
    backup["version"] = json!(4);
    backup["settings"]["defaultCardColor"] = json!("#33ee99");
    backup["days"] = json!({"2026-12-15":day("Day","notes",Value::Null,false)});
    backup["boards"][0]["notes"][0]["cardColor"] = json!("#19ac7d");
    backup["boards"][0]["sketchLayers"] = json!([{"id":0,"name":"INK","visible":true}]);
    let stroke = json!({"type":"pen","tip":"stamp","brush":"pencil","width":27,"color":"#125588",
        "opacity":65,"pressure":[15,85],"spacing":45,"layer":0,
        "points":[[12,34],[100,110]],"stamp":{"w":2,"h":3,"a":"QIB//3AA"}});
    backup["boards"][0]["sketch"] = json!([stroke]);
    assert!(validate_export_workspace(&backup).is_ok());
    let board = json!({"app":"FNS","format":"fns-board","version":3,"board":backup["boards"][0]});
    assert!(validate_export_board(&board).is_ok());
    let current = json!({"boards":[]});
    for expected in [backup.clone(), board.clone()] {
        let restored = store
            .import(current.clone(), expected.clone(), "Copy".into(), 1.0, 0.0)
            .unwrap();
        assert_eq!(restored["boards"][0]["sketch"][0], stroke);
        assert_eq!(
            restored["boards"][0]["notes"][0]["cardColor"],
            json!("#19ac7d")
        );
        if expected["format"] == "fns-workspace" {
            assert_eq!(restored["days"], backup["days"]);
            assert_eq!(restored["settings"]["defaultCardColor"], json!("#33ee99"));
            store.save(restored.clone()).unwrap();
            assert_eq!(store.load().unwrap(), Some(restored));
        }
    }

    for version in [1, 2, 3] {
        let mut old = backup.clone();
        old["version"] = json!(version);
        assert!(validate_export_workspace(&old).is_err());
        assert!(
            store
                .import(current.clone(), old, "Copy".into(), 1.0, 0.0)
                .is_err()
        );
    }
    let mut older_board = board.clone();
    older_board["version"] = json!(2);
    for legacy in [
        older_board,
        json!({"app":"FNS","board":board["board"]}),
        board["board"].clone(),
        json!({"boards":[board["board"]]}),
    ] {
        assert!(validate_export_board(&legacy).is_err());
        assert!(
            store
                .import(current.clone(), legacy, "Copy".into(), 1.0, 0.0)
                .is_err()
        );
    }

    let mut old = portable();
    for version in [1, 2, 3] {
        old["version"] = json!(version);
        assert!(validate_export_workspace(&old).is_ok());
        assert!(
            store
                .import(current.clone(), old.clone(), "Copy".into(), 1.0, 0.0)
                .is_ok()
        );
    }
    let rich_board = json!({"app":"FNS","format":"fns-board","version":2,
        "board":{"notes":[],"links":[],"sketch":[{"type":"pen","color":"#125588","width":8,
          "tip":"round","brush":"marker","opacity":60,"points":[[21,39]]}]}});
    let simple_board = json!({"app":"FNS","board":{"notes":[],"links":[],"sketch":[{"type":"pen",
        "color":"#125588","width":8,"points":[[21,39]]}]}});
    for old in [rich_board, simple_board] {
        assert!(validate_export_board(&old).is_ok());
        assert!(
            store
                .import(current.clone(), old, "Copy".into(), 1.0, 0.0)
                .is_ok()
        );
    }
}

#[test]
fn stamps_reject_malformed_or_ambiguous_alpha_without_mutating_current() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert_eq!(store.load().unwrap(), None);
    let current = db();
    store.save(current.clone()).unwrap();
    let exact = fs::read(dir.0.join(DATA)).unwrap();
    let base = json!({"type":"pen","tip":"stamp","points":[[1,2],[3,4]],"width":20,"color":"#ab1234",
        "stamp":{"w":1,"h":1,"a":"gA=="}});
    let envelope = |stroke| {
        json!({"app":"FNS","format":"fns-board","version":3,
        "board":{"notes":[],"links":[],"sketch":[stroke]}})
    };
    assert!(validate_export_board(&envelope(base.clone())).is_ok());

    let mut invalid = vec![];
    for stamp in [
        Value::Null,
        json!({"w":0,"h":1,"a":"gA=="}),
        json!({"w":49,"h":1,"a":"gA=="}),
        json!({"w":1,"h":99999999999_u64,"a":"gA=="}),
        json!({"w":1.5,"h":1,"a":"gA=="}),
        json!({"w":"1","h":1,"a":"gA=="}),
        json!({"w":1,"h":1,"a":"AA=="}),
        json!({"w":1,"h":1,"a":"gB=="}),
        json!({"w":1,"h":1,"a":"gA"}),
        json!({"w":1,"h":1,"a":"gA+/"}),
        json!({"w":1,"h":1,"a":"gA=?"}),
        json!({"w":1,"h":1,"a":"gA==\n"}),
        json!({"w":2,"h":1,"a":"gA=="}),
        json!({"w":1,"h":1,"a":"gA==","extra":0}),
        json!({"w":1,"h":1,"href":"gA=="}),
    ] {
        let mut stroke = base.clone();
        stroke["stamp"] = stamp;
        invalid.push(stroke);
    }
    for spacing in [json!(4), json!(201), json!(10.5), json!(null), json!("25")] {
        let mut stroke = base.clone();
        stroke["spacing"] = spacing;
        invalid.push(stroke);
    }
    for (field, value) in [
        ("tip", json!("round")),
        ("type", json!("line")),
        ("tip", Value::Null),
    ] {
        let mut stroke = base.clone();
        stroke[field] = value;
        invalid.push(stroke);
    }
    let mut absent = base.clone();
    absent.as_object_mut().unwrap().remove("stamp");
    invalid.push(absent);
    let spacing_only =
        json!({"type":"pen","width":8,"color":"#111111","points":[[1,2]],"spacing":5});
    invalid.push(spacing_only);
    for stroke in invalid {
        let board = envelope(stroke.clone());
        assert!(validate_export_board(&board).is_err(), "{stroke}");
        assert!(
            store
                .import(current.clone(), board, "Copy".into(), 1.0, 0.0)
                .is_err(),
            "{stroke}"
        );
        let mut updated = current.clone();
        updated["boards"][0]["sketch"] = json!([stroke]);
        assert!(store.save(updated).is_err(), "{stroke}");
    }
    assert_eq!(fs::read(dir.0.join(DATA)).unwrap(), exact);
    assert_eq!(store.load().unwrap(), Some(current));

    let mut maximal = base;
    maximal["stamp"] = json!({"w":48,"h":48,"a":"AQID".repeat(768)});
    maximal["spacing"] = json!(200);
    assert!(validate_export_board(&envelope(maximal)).is_ok());
}

#[test]
fn material_is_portable_but_device_backdrop_opt_in_is_not() {
    let dir = Temp::new();
    let mut store = Storage::open(&dir.0).unwrap();
    assert_eq!(store.load().unwrap(), None);
    let mut backup = portable();
    backup["settings"]["appOpacity"] = json!(16);
    backup["settings"]["bgOpacity"] = json!(37);
    backup["settings"]["glassTheme"] = json!(true);
    backup["settings"]["showShapes"] = json!(false);
    backup["settings"]["showBlobs"] = json!(false);
    backup["settings"]["windowMaterial"] = json!("frosted");
    assert!(validate_export_workspace(&backup).is_ok());

    let mut untrusted = backup.clone();
    untrusted["settings"]["windowMaterialBackdrop"] = json!(true);
    assert!(validate_export_workspace(&untrusted).is_err());
    let restored = store
        .import(json!({"boards":[]}), untrusted, "Copy".into(), 1.0, 0.0)
        .unwrap();
    for field in [
        "appOpacity",
        "bgOpacity",
        "glassTheme",
        "showShapes",
        "showBlobs",
        "windowMaterial",
    ] {
        assert_eq!(restored["settings"][field], backup["settings"][field]);
    }
    assert!(restored["settings"].get("windowMaterialBackdrop").is_none());
    store.save(restored.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(restored.clone()));

    let mut opted_in = restored.clone();
    opted_in["settings"]["windowMaterialBackdrop"] = json!(true);
    store.save(opted_in.clone()).unwrap();
    assert_eq!(store.load().unwrap(), Some(opted_in.clone()));
    let mut bad = backup;
    bad["settings"]["windowMaterial"] = json!("arbitrary");
    assert!(
        store
            .import(json!({"boards":[]}), bad, "Copy".into(), 1.0, 0.0)
            .is_err()
    );
    assert_eq!(store.load().unwrap(), Some(opted_in));
}
