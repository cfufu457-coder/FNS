//! Canvas transfer fixtures. Included only as a test submodule of migration.
use super::{merge, validate_board_export, validate_portable_export, validate_workspace_file};
use serde_json::{Value, json};

const WHITE_PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=";

fn board(id: &str) -> Value {
    json!({
        "id": id, "name": "План и рисунок", "x": 44, "y": 53,
        "notes": [
            {"id":"note-a","text":"Не потерять","marks":[{"id":"ma","fx":0.2,"fy":0.3},{"id":"mb","fx":0.5,"fy":0.7}],
             "markLinks":[["ma","mb"]]},
            {"id":"note-b","text":"日本語"}
        ],
        "links": [["note-a","note-b"]],
        "modules": [
            {"id":"raster-a","kind":"raster_editor","version":1,"mode":"Normal",
             "pos":{"x":120.5,"y":88.0},"size":{"x":560,"y":390},
             "state":{"width":1,"height":1,"active_layer":"layer1","next_layer":2,
                "brush":{"diameter":12.0,"hardness":0.9,"opacity":1.0,"color":[56,22,107,255],"erase":false},
                "layers":[{"id":"layer1","name":"Слой 1","visible":true,"opacity":255,"blend":"normal","asset_id":"local-raster"}]}},
            {"id":"future-b","kind":"custom_vision","version":19,"mode":"Minimized",
             "pos":{"x":900,"y":24},"size":{"x":400,"y":300},
             "state":{"arbitrary":{"ключ":[true,null,"保留"]},"unknownColor":"<not markup>"},
             "futureExtension":{"nested":["v19",42]}}
        ],
        "moduleAssets":{"local-raster":WHITE_PNG},
        "moduleLinks": [
            {"from":{"module_id":"raster-a","port_key":"image_out"},
             "to":{"module_id":"future-b","port_key":"receive"}},
            {"from":{"module_id":"future-b","port_key":"result"},
             "to":{"module_id":"note-b","port_key":"note-image"}}
        ]
    })
}

fn board_file(version: u32, board: Value) -> Value {
    json!({"app":"FNS","format":"fns-board","version":version,"board":board})
}

fn workspace_file(version: u32, boards: Vec<Value>) -> Value {
    let board_links = if boards.len() > 1 {
        json!([[boards[0]["id"], boards[1]["id"]]])
    } else {
        json!([])
    };
    json!({"app":"FNS","format":"fns-workspace","version":version,"boards":boards,
        "boardLinks":board_links,"settings":{"lang":"RU"}})
}

fn empty() -> Value {
    json!({"boards":[],"boardLinks":[]})
}

fn check_after_copy(src: &Value, copied: &Value) {
    let note_a = &copied["notes"][0];
    let note_b = &copied["notes"][1];
    let raster = &copied["modules"][0];
    let future = &copied["modules"][1];

    assert_ne!(copied["id"], src["id"]);
    assert_ne!(note_a["id"], src["notes"][0]["id"]);
    assert_ne!(note_b["id"], src["notes"][1]["id"]);
    assert_ne!(raster["id"], src["modules"][0]["id"]);
    assert_ne!(future["id"], src["modules"][1]["id"]);
    assert_eq!(copied["links"], json!([[note_a["id"], note_b["id"]]]));
    assert_eq!(note_a["text"], src["notes"][0]["text"]);
    assert_eq!(note_b["text"], src["notes"][1]["text"]);
    assert_eq!(
        note_a["markLinks"],
        json!([[note_a["marks"][0]["id"], note_a["marks"][1]["id"]]])
    );

    let mut raster_expected = src["modules"][0].clone();
    raster_expected["id"] = raster["id"].clone();
    assert_eq!(*raster, raster_expected);
    let mut future_expected = src["modules"][1].clone();
    future_expected["id"] = future["id"].clone();
    assert_eq!(
        *future, future_expected,
        "unknown kind, version, settings and extension fields survive"
    );
    assert_eq!(copied["moduleAssets"], src["moduleAssets"]);
    assert_eq!(
        copied["moduleLinks"],
        json!([
            {"from":{"module_id":raster["id"],"port_key":"image_out"},
             "to":{"module_id":future["id"],"port_key":"receive"}},
            {"from":{"module_id":future["id"],"port_key":"result"},
             "to":{"module_id":note_b["id"],"port_key":"note-image"}}
        ])
    );
}

#[test]
fn canvas_board_v5_remaps_module_links_without_rewriting_note_graph_and_state() {
    let src = board("source");
    let file = board_file(5, src.clone());
    validate_board_export(&file).unwrap();
    let merged = merge(empty(), file, "Imported".into(), 240.0, 330.0).unwrap();
    let imported = &merged["boards"][0];
    check_after_copy(&src, imported);
    validate_board_export(&board_file(5, imported.clone())).unwrap();
}

#[test]
fn canvas_workspace_v6_remaps_each_board_scope_and_the_workspace_board_link() {
    // Different boards may each use the same local note and module IDs.
    let first = board("source-one");
    let second = board("source-two");
    let copy = workspace_file(6, vec![first.clone(), second.clone()]);
    validate_workspace_file(&copy).unwrap();
    validate_portable_export(&copy).unwrap();
    let merged = merge(empty(), copy, "Imported".into(), 0.0, 0.0).unwrap();
    let a = &merged["boards"][0];
    let b = &merged["boards"][1];
    check_after_copy(&first, a);
    check_after_copy(&second, b);
    assert_ne!(a["modules"][0]["id"], b["modules"][0]["id"]);
    assert_ne!(a["notes"][1]["id"], b["notes"][1]["id"]);
    assert_eq!(merged["boardLinks"], json!([[a["id"], b["id"]]]));
    assert_eq!(merged["settings"]["lang"], "RU");
}

#[test]
fn pre_canvas_and_untagged_files_cannot_silently_drop_canvas_data() {
    let src = board("source");
    for version in [2, 3, 4, 6] {
        let file = board_file(version, src.clone());
        assert!(validate_board_export(&file).is_err());
        assert!(merge(empty(), file, "Imported".into(), 0.0, 0.0).is_err());
    }
    for version in [1, 2, 3, 4, 5, 7] {
        let file = workspace_file(version, vec![src.clone()]);
        assert!(validate_portable_export(&file).is_err());
        assert!(merge(empty(), file, "Imported".into(), 0.0, 0.0).is_err());
    }
    let untagged = json!({"app":"FNS","board":src});
    assert!(validate_board_export(&untagged).is_err());
    assert!(merge(empty(), untagged, "Imported".into(), 0.0, 0.0).is_err());

    let mut old = src;
    for key in ["modules", "moduleLinks", "moduleAssets"] {
        old.as_object_mut().unwrap().remove(key);
    }
    validate_board_export(&board_file(4, old.clone())).unwrap();
    validate_portable_export(&workspace_file(5, vec![old.clone()])).unwrap();
    let imported = merge(empty(), board_file(4, old), "Imported".into(), 0.0, 0.0).unwrap();
    let b = &imported["boards"][0];
    assert!(b.get("modules").is_none());
    assert_eq!(
        b["links"],
        json!([[b["notes"][0]["id"], b["notes"][1]["id"]]])
    );
}

#[test]
fn canvas_import_rejects_dangling_links_missing_assets_and_note_id_collisions() {
    let src = board("source");
    let mut missing_note = src.clone();
    missing_note["moduleLinks"][1]["to"]["module_id"] = json!("lost");
    let mut wrong_port = src.clone();
    wrong_port["moduleLinks"][0]["from"]["port_key"] = json!("image_in");
    let mut note_collision = src.clone();
    note_collision["modules"][0]["id"] = json!("note-a");
    note_collision["moduleLinks"][0]["from"]["module_id"] = json!("note-a");
    let mut duplicate_link = src.clone();
    let duplicate = duplicate_link["moduleLinks"][1].clone();
    duplicate_link["moduleLinks"]
        .as_array_mut()
        .unwrap()
        .push(duplicate);
    let mut missing_asset = src;
    missing_asset["moduleAssets"] = json!({});
    for malformed in [
        missing_note,
        wrong_port,
        note_collision,
        duplicate_link,
        missing_asset,
    ] {
        let file = board_file(5, malformed);
        assert!(validate_board_export(&file).is_err());
        assert!(merge(empty(), file, "Imported".into(), 0.0, 0.0).is_err());
    }
}

#[test]
fn canvas_import_rejects_header_only_png_without_creating_a_board() {
    let mut broken = board("source");
    broken["moduleAssets"]["local-raster"] =
        json!(&WHITE_PNG[.."data:image/png;base64,".len() + 44]);
    let incoming = board_file(5, broken);
    assert!(validate_board_export(&incoming).is_err());
    assert!(merge(empty(), incoming, "Imported".into(), 240.0, 330.0).is_err());
}

#[test]
fn canvas_import_rejects_png_whose_dimensions_disagree_with_document() {
    let mut bad = board("source");
    bad["modules"][0]["state"]["height"] = json!(2);
    assert!(validate_board_export(&board_file(5,bad)).is_err());
}

#[test]
fn structural_threads_remap_and_stay_separate_from_ports() {
    let mut src=board("scope");
    src["referenceLinks"]=json!([["note-a","future-b"],["raster-a","future-b"]]);
    let file=board_file(6,src.clone());
    validate_board_export(&file).unwrap();
    validate_workspace_file(&workspace_file(7,vec![src.clone()])).unwrap();
    let merged=merge(empty(),file,"".into(),0.,0.).unwrap();
    let copy=&merged["boards"][0];
    check_after_copy(&src,copy);
    assert_eq!(copy["referenceLinks"],json!([
        [copy["notes"][0]["id"],copy["modules"][1]["id"]],
        [copy["modules"][0]["id"],copy["modules"][1]["id"]]
    ]));
    assert!(validate_board_export(&board_file(5,src.clone())).is_err());
    assert!(validate_workspace_file(&workspace_file(6,vec![src.clone()])).is_err());
    for refs in [
        json!([["absent","future-b"]]), json!([["note-a","note-a"]]),
        json!([["note-a","note-b"]]), json!([["future-b","note-b"],["note-b","future-b"]]),
        json!([["note-b",null]]), json!([["note-a","future-b","extra"]])
    ] {
        src["referenceLinks"]=refs;
        assert!(validate_board_export(&board_file(6,src.clone())).is_err());
    }
}

#[test]
fn archive_board_and_workspace_require_the_archive_schema_and_verify_digests() {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use sha2::{Digest, Sha256};
    let mut source = board("source");
    let bytes = b"PK\x03\x04native openraster fixture";
    let key = format!("ora_{:x}", Sha256::digest(bytes));
    source["moduleAssets"][&key] = json!(format!("data:image/openraster;base64,{}", STANDARD.encode(bytes)));
    source["modules"][1]["state"]["original_archive"] = json!(key);
    source["referenceLinks"] = json!([["note-a","future-b"]]);
    let input = board_file(7, source.clone());
    validate_board_export(&input).unwrap();
    validate_portable_export(&workspace_file(8, vec![source.clone()])).unwrap();
    assert!(validate_board_export(&board_file(6, source.clone())).is_err());
    assert!(validate_portable_export(&workspace_file(7, vec![source.clone()])).is_err());
    let merged = merge(empty(), input, "Imported".into(), 0.0, 0.0).unwrap();
    assert_eq!(merged["boards"][0]["moduleAssets"][&key], source["moduleAssets"][&key]);
    source["moduleAssets"][&key] = json!(format!("data:image/openraster;base64,{}", STANDARD.encode(b"PK\x03\x04different")));
    assert!(validate_board_export(&board_file(7, source)).is_err());
}
