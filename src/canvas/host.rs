//! Single active board, single pointer owner. Worker-side only; the WebView
//! paints cheap previews and saves only committed snapshots through Storage.
use super::{module::*, registry::ModuleRegistry, window::*};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const MAX_MODULES: usize = 32;
const MAX_LINKS: usize = 256;
const MAX_ASSETS: usize = 24 * 1024 * 1024;
const MAX_BOARD_PIXELS_BYTES: usize = 192 * 1024 * 1024;
type Reply<T> = Result<T, String>;
fn read<T: DeserializeOwned>(v: &Value, key: &str) -> Reply<T> {
    serde_json::from_value(v.get(key).cloned().unwrap_or(Value::Null))
        .map_err(|_| format!("Некорректное поле модуля: {key}"))
}
fn text<'a>(v: &'a Value, key: &str) -> Reply<&'a str> {
    v[key]
        .as_str()
        .ok_or_else(|| format!("Нет поля модуля: {key}"))
}
fn key(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn req_id<'a>(v: &'a Value, k: &str) -> Reply<&'a str> {
    let s = text(v, k)?;
    if key(s) {
        Ok(s)
    } else {
        Err("Некорректный ID модуля".into())
    }
}
fn camera(v: &Value) -> Reply<(Camera, Rect)> {
    let camera: Camera = read(v, "camera")?;
    let rect: Rect = read(v, "viewport")?;
    if !(0.009..=4.0).contains(&camera.zoom)
        || !camera.pan.finite()
        || !rect.pos.finite()
        || !rect.size.finite()
        || rect.size.x <= 0.
        || rect.size.y <= 0.
        || rect.size.x > 32768.
        || rect.size.y > 32768.
    {
        return Err("Некорректный вид холста".into());
    }
    Ok((camera, rect))
}
fn number(v: &Value, k: &str) -> Reply<f32> {
    let n = read::<f32>(v, k)?;
    if n.is_finite() && n.abs() < 1_000_000.0 {
        Ok(n)
    } else {
        Err("Некорректная координата".into())
    }
}
fn point(v: &Value) -> Reply<Vec2> {
    Ok(Vec2 {
        x: number(v, "x")?,
        y: number(v, "y")?,
    })
}
fn pixel_layer(state: &Value) -> usize {
    let w = state["width"].as_u64().unwrap_or(0).min(2048) as usize;
    let h = state["height"].as_u64().unwrap_or(0).min(2048) as usize;
    w * h * 4
}
fn pixels(e: &WindowSnapshot) -> usize {
    if !matches!(e.kind.as_str(),"raster_editor"|"fls_editor") || e.version != 1 {
        return 0;
    }
    if e.kind=="fls_editor" { return e.state["layers"].as_array().into_iter().flatten().take(17).map(|l|pixel_layer(&l["meta"])).sum(); }
    pixel_layer(&e.state) * e.state["layers"].as_array().map_or(0, |v| v.len().min(16))
}
fn png_input(s: &str) -> Reply<Vec<u8>> {
    let s = s.strip_prefix("data:image/png;base64,").unwrap_or(s);
    if s.len() > 6 * 1024 * 1024 {
        return Err("Растровый ресурс слишком большой".into());
    }
    let bytes = STANDARD.decode(s).map_err(|_| "Некорректный PNG")?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Ожидался PNG".into());
    }
    Ok(bytes)
}
fn png_output(b: &[u8]) -> String {
    format!("data:image/png;base64,{}", STANDARD.encode(b))
}
struct Entry {
    saved: WindowSnapshot,
    window: Option<CanvasWindow>,
    opaque: Option<Value>,
}
#[derive(Clone, Debug, Eq, PartialEq, serde::Serialize, serde::Deserialize)]
struct Link {
    from: End,
    to: End,
}
#[derive(Clone, Debug, Eq, PartialEq, serde::Serialize, serde::Deserialize)]
struct End {
    module_id: String,
    port_key: String,
}
#[derive(Clone, Debug)]
enum Owner {
    Frame(String, u32),
    Body(String, u32),
}
pub struct Host {
    binary: Option<super::binary::BinaryAssets>,
    registry: ModuleRegistry,
    overlay_kinds: BTreeSet<&'static str>,
    board: String,
    board_generation: u64,
    entries: Vec<Entry>,
    links: Vec<Link>,
    assets: BTreeMap<String, Vec<u8>>,
    note_targets: BTreeMap<String, String>,
    owner: Option<Owner>,
}
impl Host {
    pub fn new() -> Self {
        let mut registry = ModuleRegistry::default();
        let overlay_kinds = crate::modules::register_builtins(&mut registry);
        Self::with_registry(registry, overlay_kinds)
    }
    fn with_registry(registry: ModuleRegistry, overlay_kinds: BTreeSet<&'static str>) -> Self {
        Self {
            registry,
            overlay_kinds,
            binary: None,
            board: String::new(),
            board_generation: 0,
            entries: vec![],
            links: vec![],
            assets: BTreeMap::new(),
            note_targets: BTreeMap::new(),
            owner: None,
        }
    }
    pub fn with_binary(pool:super::binary::BinaryAssets)->Self{let mut h=Self::new();h.binary=Some(pool);h}
    fn index(&self, id: &str) -> Reply<usize> {
        self.entries
            .iter()
            .position(|e| e.saved.id.0 == id)
            .ok_or_else(|| "Окно модуля не найдено".into())
    }
    fn w_mut(&mut self, i: usize) -> Reply<&mut CanvasWindow> {
        self.entries[i]
            .window
            .as_mut()
            .ok_or_else(|| "Тип модуля недоступен".into())
    }
    fn open(&mut self, r: &Value, board: String) -> Reply<()> {
        let raw = r["modules"].as_array().ok_or("Нет окон доски")?;
        if raw.len() > MAX_MODULES {
            return Err("Слишком много окон".into());
        }
        let input: Vec<WindowSnapshot> = read(r, "modules")?;
        let links: Vec<Link> = read(r, "moduleLinks")?;
        let raw_asset: BTreeMap<String, String> = read(r, "assets")?;
        if input.len() > MAX_MODULES || links.len() > MAX_LINKS || raw_asset.len() > 512 {
            return Err("Слишком много объектов на доске".into());
        }
        if input.iter().map(pixels).sum::<usize>() > MAX_BOARD_PIXELS_BYTES {
            return Err("Слишком много растровых слоёв на одной доске".into());
        }
        let mut ids = BTreeSet::new();
        let mut assets = BTreeMap::new();
        let mut total = 0;
        for (id, s) in raw_asset {
            if !key(&id) {
                return Err("Неверный ID растрового ресурса".into());
            }
            let b = if super::binary::is_stored_id(&id) && s == super::binary::BinaryAssets::marker(&id) {
                self.binary.as_ref().and_then(|p|p.get(&id)).ok_or("Нет ресурса холста")?.to_vec()
            } else {
                let b=if super::binary::is_archive(&id) {
                    crate::storage::migration::canvas_data::decode_archive(&id,&s)?
                } else { png_input(&s)? };
                if super::binary::is_stored_id(&id) && let Some(pool)=&self.binary {pool.put(&id,&b)?;}
                b
            };
            total += b.len();
            if total > MAX_ASSETS {
                return Err("Слишком много растровых ресурсов".into());
            }
            assets.insert(id, b);
        }
        let mut entries = Vec::new();
        for (row, original) in input.into_iter().zip(raw) {
            if !key(&row.id.0)
                || !key(&row.kind)
                || !ids.insert(row.id.0.clone())
                || row.version == 0
            {
                return Err("Некорректная запись окна".into());
            }
            let window = match self.registry.restore(
                &row.kind,
                row.id.clone(),
                row.version,
                row.state.clone(),
            ) {
                Ok(mut module) => {
                    // A corrupted local resource should not make healthy
                    // windows unopenable. Keep the opaque row byte-for-byte.
                    if module.hydrate(&|id| assets.get(id).cloned()).is_err() {
                        None
                    } else {
                        CanvasWindow::restore(module, &row).ok()
                    }
                }
                // Leave incompatible or damaged module data as an inert row.
                // Its original state and assets remain available for recovery.
                Err(_) => None,
            };
            let opaque = window.is_none().then(|| original.clone());
            entries.push(Entry {
                saved: row,
                window,
                opaque,
            });
        }
        let notes = r
            .get("noteTargets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut note_targets = BTreeMap::new();
        if notes.len() > 10_000 {
            return Err("Слишком много заметок".into());
        }
        for n in notes {
            let i = req_id(&n, "id")?;
            let k = text(&n, "kind")?;
            if !matches!(k, "note-image" | "slide-image") || ids.contains(i) {
                return Err("Некорректный порт заметки".into());
            }
            note_targets.insert(i.into(), k.into());
        }
        for l in &links {
            if !ids.contains(&l.from.module_id)
                || !key(&l.from.port_key)
                || !key(&l.to.port_key)
                || !key(&l.to.module_id)
            {
                return Err("Неизвестный порт на доске".into());
            }
        }
        self.owner = None;
        self.board = board;
        self.board_generation = self.board_generation.wrapping_add(1);
        self.entries = entries;
        self.assets = assets;
        self.links = links;
        self.note_targets = note_targets;
        Ok(())
    }
    fn sync_entry(&mut self, i: usize) {
        if let Some(window) = &self.entries[i].window {
            let saved = window.snapshot(&self.entries[i].saved.kind, self.entries[i].saved.version);
            self.entries[i].saved = saved;
        }
    }
    fn updates(
        &mut self,
        i: usize,
        ctx: &AppContext,
        delta: &mut BTreeMap<String, String>,
        notes: &mut Vec<Value>,
        route: bool,
    ) -> Reply<()> {
        let id = self.entries[i].saved.id.0.clone();
        let mut total = self.assets.values().map(Vec::len).sum::<usize>();
        let bounded = AppContext {
            elapsed_ms: ctx.elapsed_ms,
            events: ctx.events.clone(),
            inputs: ctx.inputs.clone(),
            asset_inputs: ctx.asset_inputs.clone(),
            asset_write_budget: Some(MAX_ASSETS.saturating_sub(total)),
        };
        let (writes, outputs) = {
            let w = self.w_mut(i)?;
            w.update(&bounded);
            (w.take_asset_writes(), w.take_outputs())
        };
        self.commit_writes(i, writes, delta, &mut total)?;
        if route {
            let from_ports = self.w_mut(i)?.ports();
            for output in outputs {
                if !from_ports.iter().any(|p| {
                    p.key == output.port_key
                        && p.direction == Direction::Output
                        && p.payload == output.value.kind()
                }) {
                    continue;
                }
                let links: Vec<_> = self
                    .links
                    .iter()
                    .filter(|l| l.from.module_id == id && l.from.port_key == output.port_key)
                    .cloned()
                    .collect();
                for link in links {
                    let mut next = AppContext::default();
                    let Payload::RasterPng { asset_id } = &output.value else {
                        continue;
                    };
                    let Some(b) = self.assets.get(asset_id).filter(|b| b.starts_with(b"\x89PNG\r\n\x1a\n")).cloned() else {
                        continue;
                    };
                    if let Ok(target) = self.index(&link.to.module_id) {
                        let Some(w) = self.entries[target].window.as_ref() else {
                            continue;
                        };
                        if !w.ports().iter().any(|p| {
                            p.key == link.to.port_key
                                && p.direction == Direction::Input
                                && p.payload == output.value.kind()
                        }) {
                            continue;
                        }
                        if self.entries.iter().map(|e| pixels(&e.saved)).sum::<usize>()
                            + pixel_layer(&self.entries[target].saved.state)
                            > MAX_BOARD_PIXELS_BYTES
                        {
                            continue;
                        }
                        next.inputs.push(PortInput {
                            port_key: link.to.port_key,
                            value: output.value.clone(),
                        });
                        next.asset_inputs.push((asset_id.clone(), b));
                        self.updates(target, &next, delta, notes, false)?;
                    } else if self.note_targets.get(&link.to.module_id) == Some(&link.to.port_key) {
                        let mut note=json!({"id":link.to.module_id,"kind":link.to.port_key,"asset_id":asset_id});
                        if let Some(pool)=&self.binary && super::binary::is_id(asset_id) {
                            // Explicit port delivery creates an independent note copy. No image
                            // bytes enter the IPC response, even for an opaque native extension.
                            pool.grant_note(&self.board,asset_id)?;
                            note["source"]=json!(format!("./note-images/{}/{asset_id}",self.board));
                        } else {
                            note["png"]=json!(png_output(&b));
                        }
                        notes.push(note);
                    }
                }
            }
        }
        Ok(())
    }
    fn connection(&self, l: &Link) -> bool {
        if l.from.module_id == l.to.module_id {
            return false;
        }
        let Ok(i) = self.index(&l.from.module_id) else {
            return false;
        };
        let Some(w) = self.entries[i].window.as_ref() else {
            return false;
        };
        let ports = w.ports();
        let Some(from) = ports
            .iter()
            .find(|p| p.key == l.from.port_key && p.direction == Direction::Output)
        else {
            return false;
        };
        if let Ok(j) = self.index(&l.to.module_id) {
            self.entries[j].window.as_ref().is_some_and(|t| {
                t.ports()
                    .iter()
                    .any(|p| p.key == l.to.port_key && from.connects_to(p))
            })
        } else {
            from.payload == PayloadKind::RasterPng
                && self.note_targets.get(&l.to.module_id) == Some(&l.to.port_key)
        }
    }
    fn commit_writes(
        &mut self,
        i: usize,
        writes: Vec<(String, Vec<u8>)>,
        delta: &mut BTreeMap<String, String>,
        total: &mut usize,
    ) -> Reply<()> {
        // A module emits a batch of immutable PNGs for a single document edit.
        // Never publish a partial batch or advance its saved metadata on failure.
        let staged = (|| -> Reply<BTreeMap<String,(Vec<u8>,String)>> {
            let e=&self.entries[i];
            let candidate=e.window.as_ref().ok_or("Недоступный модуль")?.snapshot(&e.saved.kind,e.saved.version);
            let peers=self.entries.iter().enumerate().filter(|(index,_)|*index!=i).map(|(_,e)|pixels(&e.saved)).sum::<usize>();
            if peers.saturating_add(pixels(&candidate))>MAX_BOARD_PIXELS_BYTES{return Err("Слишком много растровых слоёв на доске".into())}
            let mut staged:BTreeMap<String,(Vec<u8>,String)>=BTreeMap::new();
            for (k,b) in writes {
                let archive = super::binary::is_archive(&k);
                if !key(&k) || if archive { !crate::storage::migration::canvas_data::valid_archive(&k, &b) } else {
                    !b.starts_with(b"\x89PNG\r\n\x1a\n") || b.len()>4*1024*1024
                } {return Err("Неверный ресурс модуля".into())}
                if let Some(old)=self.assets.get(&k).or_else(||staged.get(&k).map(|v|&v.0)){
                    if old==&b{continue}
                    return Err("Растровый ID уже занят".into())
                }
                *total+=b.len();
                if *total>MAX_ASSETS||self.assets.len()+staged.len()>=512{return Err("Хранилище растровых ресурсов заполнено".into())}
                let wire=if super::binary::is_stored_id(&k) && let Some(pool)=&self.binary { pool.put(&k,&b)? }
                    else if archive { super::binary::portable_archive(&b) } else { png_output(&b) };
                staged.insert(k,(b,wire));
            }
            Ok(staged)
        })();
        let staged=match staged{
            Ok(rows)=>rows,
            Err(error)=>{
                let old=&self.entries[i].saved;
                let restored=self.registry.restore(&old.kind,old.id.clone(),old.version,old.state.clone()).and_then(|mut module|{
                    module.hydrate(&|id|self.assets.get(id).cloned())?;
                    CanvasWindow::restore(module,old).map_err(str::to_owned)
                });
                self.entries[i].window=restored.ok();
                return Err(error)
            }
        };
        for (k,(b,wire)) in staged {delta.insert(k.clone(),wire);self.assets.insert(k,b);}
        self.sync_entry(i);
        Ok(())
    }

    pub(crate) fn project_generation(&self, request: &super::project::Request) -> Reply<u64> {
        self.project_index(request)?;
        Ok(self.board_generation)
    }

    fn project_index(&self, request: &super::project::Request) -> Reply<usize> {
        if self.board != request.board_id || self.owner.is_some() {
            return Err("Доска сменилась или занят инструмент".into());
        }
        let i = self.index(&request.id)?;
        if !self.overlay_kinds.contains(self.entries[i].saved.kind.as_str()) ||
            !self.entries[i].window.as_ref().is_some_and(|w| w.supports_project(request.format.as_str())) {
            return Err("Модуль не поддерживает этот формат проекта".into());
        }
        Ok(i)
    }

    pub(crate) fn project_export(&self, request: &super::project::Request) -> Reply<Vec<u8>> {
        let i = self.project_index(request)?;
        self.entries[i].window.as_ref().ok_or("Недоступный модуль")?.export_project(request.format.as_str())
    }

    pub(crate) fn project_import(&mut self, request: &super::project::Request, generation: u64, bytes: &[u8]) -> Reply<Value> {
        if self.board_generation != generation {
            return Err("Доска сменилась, проект не открыт".into());
        }
        let i = self.project_index(request)?;
        let mut total = self.assets.values().map(Vec::len).sum::<usize>();
        let budget = MAX_ASSETS.saturating_sub(total);
        let window = self.w_mut(i)?;
        window.import_project(request.format.as_str(), bytes, budget)?;
        let writes = window.take_asset_writes();
        let mut delta = BTreeMap::new();
        self.commit_writes(i, writes, &mut delta, &mut total)?;
        Ok(self.response(delta, Vec::new(), true, None, false))
    }

    fn cleanup(&mut self) {
        // Preserve the complete opaque table if an unrecognized type is present.
        if self.entries.iter().any(|e| e.window.is_none()) {
            return;
        }
        let mut refs = BTreeSet::new();
        fn collect(v: &Value, out: &mut BTreeSet<String>) {
            match v {
                Value::String(s) => {
                    out.insert(s.clone());
                }
                Value::Array(a) => a.iter().for_each(|v| collect(v, out)),
                Value::Object(o) => o.values().for_each(|v| collect(v, out)),
                _ => {}
            }
        }
        for e in &self.entries {
            collect(&e.saved.state, &mut refs);
        }
        self.assets.retain(|id, _| refs.contains(id));
    }
    fn response(
        &mut self,
        mut delta: BTreeMap<String, String>,
        notes: Vec<Value>,
        committed: bool,
        debug: Option<Value>,
        fast: bool,
    ) -> Value {
        if committed {
            self.cleanup();
            delta.retain(|id, _| self.assets.contains_key(id));
        }
        if let Some(pool) = &self.binary {pool.active(&self.board,self.assets.keys());}
        let views: Vec<_> = if fast {
            vec![]
        } else {
            self.entries
                .iter_mut()
                .map(|e| {
                    let mut u = Ui::default();
                    let overlay = e.window.is_some() && self.overlay_kinds.contains(e.saved.kind.as_str());
                    let (title, ports) = if let Some(w) = e.window.as_mut() {
                        // A legacy minimized overlay editor still needs its view descriptor.
                        // Opening it does not change saved mode, geometry, state or links.
                        if e.saved.mode != Mode::Minimized || overlay {
                            w.draw(
                                &mut u,
                                Rect {
                                    pos: Vec2::default(),
                                    size: e.saved.size,
                                },
                                1.,
                            );
                        }
                        (w.title().to_string(), w.ports())
                    } else {
                        (format!("Недоступный модуль: {}", e.saved.kind), vec![])
                    };
                    json!({"id":e.saved.id,"title":title,"ports":ports,"view":u.view,
                        "presentation":if overlay {"overlay"} else {"inline"}})
                })
                .collect()
        };
        json!({"boardId":self.board,"modules":self.entries.iter().map(|e|e.opaque.clone().unwrap_or_else(||json!(e.saved))).collect::<Vec<_>>(),
            "moduleLinks":self.links,"views":views,"kinds":self.catalog(),
            "assets":delta,"assetIds":self.assets.keys().collect::<Vec<_>>(),"noteOutputs":notes,
            "committed":committed,"debug":debug,"partial":fast})
    }
    fn catalog(&self) -> Vec<Value> {
        self.registry.entries().map(|t| json!({
            "kind":t.kind,"title":t.title,"trust":t.trust_level(),
            "presentation":if self.overlay_kinds.contains(t.kind) {"overlay"} else {"inline"}
        })).collect()
    }
    pub fn handle(&mut self, text: &str) -> Reply<Value> {
        if text.len() > 37 * 1024 * 1024 {
            return Err("Запрос модуля слишком большой".into());
        }
        let r: Value = serde_json::from_str(text).map_err(|_| "Некорректный запрос модуля")?;
        let op = super::host::text(&r, "op")?;
        if op == "catalog" {
            return Ok(json!({"kinds": self.catalog()}));
        }
        let board = req_id(&r, "boardId")?;
        let mut delta = BTreeMap::new();
        let mut notes = Vec::new();
        let mut saved = false;
        let mut debug = None;
        let mut fast = false;
        if op == "open" {
            self.open(&r, board.to_owned())?;
            delta.extend(
                self.assets
                    .iter()
                    .map(|(id, b)| (id.clone(), if self.binary.is_some() && super::binary::is_stored_id(id) {super::binary::BinaryAssets::marker(id)}
                        else if super::binary::is_archive(id) {super::binary::portable_archive(b)} else {png_output(b)})),
            );
            return Ok(self.response(delta, notes, false, None, false));
        }
        if board != self.board {
            return Err("Доска уже закрыта".into());
        }
        match op {
            "snapshot" => {}
            "create" => {
                let name = super::host::text(&r, "kind")?;
                let i = req_id(&r, "id")?;
                if self.entries.len() >= MAX_MODULES
                    || self.index(i).is_ok()
                    || self.note_targets.contains_key(i)
                {
                    return Err("Лимит окон или повтор ID".into());
                }
                let pos = point(&r["pos"])?;
                let module = self.registry.new_instance(name, ModuleId(i.into()))?;
                let version = self
                    .registry
                    .entries()
                    .find(|t| t.kind == name)
                    .ok_or("Неизвестный тип")?
                    .version;
                let window = CanvasWindow::new(module, pos, Vec2 { x: 650., y: 490. })?;
                let raw = window.snapshot(name, version);
                if self.entries.iter().map(|e| pixels(&e.saved)).sum::<usize>() + pixels(&raw)
                    > MAX_BOARD_PIXELS_BYTES
                {
                    return Err("Слишком много растровых слоёв на одной доске".into());
                }
                self.entries.push(Entry {
                    saved: raw,
                    window: Some(window),
                    opaque: None,
                });
                saved = true;
            }
            "action" => {
                if self.owner.is_some() {
                    return Err("Сначала завершите жест".into());
                }
                let i = self.index(req_id(&r, "id")?)?;
                let action = match super::host::text(&r, "action")? {
                    "minimize" => WindowCommand::Minimize,
                    "maximize" => WindowCommand::ToggleMaximize,
                    "close" => WindowCommand::Close,
                    _ => return Err("Неизвестная команда окна".into()),
                };
                if action == WindowCommand::Close {
                    let id = self.entries.remove(i).saved.id.0;
                    self.links
                        .retain(|l| l.from.module_id != id && l.to.module_id != id);
                } else {
                    self.w_mut(i)?.command(action);
                    self.sync_entry(i);
                }
                saved = true;
            }
            "debug" => {
                let i = self.index(req_id(&r, "id")?)?;
                let (camera, viewport) = camera(&r)?;
                let g = self
                    .w_mut(i)?
                    .debug_geometry(camera, viewport, point(&r["point"])?);
                debug = Some(
                    json!({"outer":g.outer,"body":g.body,"resize_band_px":g.resize_band_px,"cursor_world":g.cursor_world}),
                );
                fast = true;
            }
            "frame" => {
                let id = req_id(&r, "id")?.to_owned();
                let i = self.index(&id)?;
                let p: u32 = read(&r, "pointerId")?;
                let phase = super::host::text(&r, "phase")?;
                if phase == "down" {
                    if self.owner.is_some() {
                        return Err("Холст уже занят другим жестом".into());
                    }
                    let (cam, rect) = camera(&r)?;
                    let hit = self.w_mut(i)?.press(p, point(&r["point"])?, cam, rect);
                    if !matches!(hit, Some(Hit::Header | Hit::Resize(_))) {
                        self.w_mut(i)?.finish(p, true);
                        return Err("Нет рамки под курсором".into());
                    }
                    self.owner = Some(Owner::Frame(id, p));
                    fast = true;
                } else if matches!(&self.owner,Some(Owner::Frame(a,b)) if *a==id&&*b==p) {
                    match phase {
                        "move" => {
                            self.w_mut(i)?.motion(p, point(&r["point"])?);
                            fast = true;
                        }
                        "up" => {
                            self.w_mut(i)?.motion(p, point(&r["point"])?);
                            self.w_mut(i)?.finish(p, false);
                            self.owner = None;
                            saved = true;
                        }
                        "cancel" => {
                            self.w_mut(i)?.finish(p, true);
                            self.owner = None;
                        }
                        _ => return Err("Неверная фаза жеста".into()),
                    }
                    self.sync_entry(i);
                } else {
                    return Err("Нет захвата рамки".into());
                }
            }
            "pointer" => {
                let id = req_id(&r, "id")?.to_owned();
                let i = self.index(&id)?;
                let pointer: u32 = read(&r, "pointerId")?;
                let phase = match super::host::text(&r, "phase")? {
                    "down" => Phase::Down,
                    "move" => Phase::Move,
                    "up" => Phase::Up,
                    "cancel" => Phase::Cancel,
                    _ => return Err("Неверная фаза жеста".into()),
                };
                let points = r["points"].as_array().ok_or("Нет точек жеста")?;
                if points.len() > 1024 || points.is_empty() && phase != Phase::Cancel {
                    return Err("Неверная пачка точек".into());
                }
                let mut events = vec![];
                let raster = r["space"] == "raster";
                let e = &self.entries[i].saved;
                let scale = if raster {
                    let wi = e.state["width"]
                        .as_u64()
                        .filter(|n| *n > 0)
                        .ok_or("Нет ширины растра")? as f32;
                    let hi = e.state["height"]
                        .as_u64()
                        .filter(|n| *n > 0)
                        .ok_or("Нет высоты растра")? as f32;
                    (e.size.x / wi, e.size.y / hi)
                } else {
                    (1., 1.)
                };
                for (n, item) in points.iter().enumerate() {
                    let state = if phase == Phase::Down && n == 0
                        || phase == Phase::Up && n + 1 == points.len()
                    {
                        phase
                    } else {
                        Phase::Move
                    };
                    let mut local = point(item)?;
                    local.x *= scale.0;
                    local.y *= scale.1;
                    events.push(UiEvent::Pointer {
                        id: pointer,
                        phase: state,
                        local,
                        pressure: number(item, "pressure")?.clamp(0., 1.),
                    });
                }
                if phase == Phase::Cancel {
                    events = vec![UiEvent::Pointer {
                        id: pointer,
                        phase,
                        local: Vec2::default(),
                        pressure: 0.,
                    }]
                }
                if phase == Phase::Down {
                    if self.owner.is_some() {
                        return Err("Холст уже занят".into());
                    }
                    self.owner = Some(Owner::Body(id, pointer));
                } else if !matches!(&self.owner,Some(Owner::Body(a,b)) if *a==id&&*b==pointer) {
                    return Err("Нет захвата модуля".into());
                }
                if matches!(phase, Phase::Up | Phase::Cancel) {
                    self.owner = None;
                }
                self.updates(
                    i,
                    &AppContext {
                        events,
                        ..Default::default()
                    },
                    &mut delta,
                    &mut notes,
                    false,
                )?;
                saved = phase == Phase::Up;
                fast = matches!(phase, Phase::Down | Phase::Move);
            }
            "command" => {
                if self.owner.is_some() {
                    return Err("Сначала завершите жест".into());
                }
                let i = self.index(req_id(&r, "id")?)?;
                let name = req_id(&r, "name")?;
                let e = &self.entries[i].saved;
                let growth = if !matches!(e.kind.as_str(),"raster_editor"|"fls_editor") {
                    0
                } else if matches!(name, "layer_add" | "undo" | "redo")
                    || e.kind == "fls_editor" && name == "text_add"
                {
                    pixel_layer(&e.state)
                } else if name == "set_document" {
                    pixel_layer(&r["data"]).saturating_sub(pixel_layer(&e.state))
                } else {
                    0
                };
                if growth > 0
                    && self.entries.iter().map(|e| pixels(&e.saved)).sum::<usize>() + growth
                        > MAX_BOARD_PIXELS_BYTES
                {
                    return Err("Слишком много растровых слоёв на одной доске".into());
                }
                self.updates(
                    i,
                    &AppContext {
                        events: vec![UiEvent::Command {
                            name: name.into(),
                            data: r["data"].clone(),
                        }],
                        ..Default::default()
                    },
                    &mut delta,
                    &mut notes,
                    true,
                )?;
                saved = true;
            }
            "targets" => {
                let input = r["noteTargets"]
                    .as_array()
                    .ok_or("Нет списка портов заметок")?;
                if input.len() > 10_000 {
                    return Err("Слишком много заметок".into());
                }
                let mut next = BTreeMap::new();
                for n in input {
                    let id = req_id(n, "id")?;
                    let kind = super::host::text(n, "kind")?;
                    if !matches!(kind, "note-image" | "slide-image") || self.index(id).is_ok() {
                        return Err("Некорректный порт заметки".into());
                    }
                    next.insert(id.to_string(), kind.to_string());
                }
                self.note_targets = next;
                self.links.retain(|l| {
                    self.entries.iter().any(|e| e.saved.id.0 == l.to.module_id)
                        || self.note_targets.contains_key(&l.to.module_id)
                });
                saved = true;
            }
            "link" | "unlink" => {
                let l = Link {
                    from: read(&r, "from")?,
                    to: read(&r, "to")?,
                };
                if op == "unlink" {
                    self.links.retain(|x| *x != l);
                } else if self.connection(&l) && self.links.len() < MAX_LINKS {
                    if !self.links.contains(&l) {
                        self.links.push(l);
                    }
                } else {
                    return Err("Порты несовместимы".into());
                }
                saved = true;
            }
            _ => return Err("Неизвестная команда холста".into()),
        }
        Ok(self.response(delta, notes, saved, debug, fast))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn call(host: &mut Host, v: Value) -> Value {
        host.handle(&v.to_string()).unwrap()
    }
    fn begin(host: &mut Host) {
        call(
            host,
            json!({"op":"open","boardId":"board","modules":[],"moduleLinks":[],"assets":{},
            "noteTargets":[{"id":"note","kind":"note-image"}]}),
        );
    }
    fn create(host: &mut Host, id: &str) -> Value {
        call(
            host,
            json!({"op":"create","boardId":"board","kind":"raster_editor","id":id,"pos":{"x":200.,"y":100.}}),
        )
    }
    #[test]
    fn native_project_picker_is_bound_to_the_original_board_and_module() {
        struct TestProject {
            id: ModuleId,
            value: u8,
        }
        impl CanvasModule for TestProject {
            fn id(&self) -> ModuleId { self.id.clone() }
            fn title(&self) -> &str { "Test file module" }
            fn update(&mut self, _: &AppContext) {}
            fn ui(&mut self, _: &mut Ui, _: Rect, _: f32) {}
            fn ports(&self) -> Vec<Port> { vec![] }
            fn serialize(&self) -> Value { json!(self.value) }
            fn deserialize(id: ModuleId, _: u32, state: Value) -> Result<Self, String> {
                Ok(Self { id, value: state.as_u64().unwrap_or(0) as u8 })
            }
            fn project_formats(&self) -> &[&str] { &["ora"] }
            fn import_project(&mut self, _: &str, bytes: &[u8], _: usize) -> Reply<()> {
                self.value = *bytes.last().ok_or("invalid test document")?;
                Ok(())
            }
            fn export_project(&self, _: &str) -> Reply<Vec<u8>> {
                let mut out = b"PK\x03\x04".to_vec();
                out.push(self.value);
                Ok(out)
            }
        }

        let mut registry = ModuleRegistry::default();
        registry.register(super::super::registry::ModuleType {
            kind:"test_file", title:"Test file module", version:1,
            factory:fns_canvas_sdk::registry::factory::<TestProject>,
        }).unwrap();
        let mut h = Host::with_registry(registry, BTreeSet::from(["test_file"]));
        begin(&mut h);
        let create = json!({"op":"create","boardId":"board","kind":"test_file","id":"file","pos":{"x":200.,"y":100.}});
        call(&mut h, create.clone());
        let request = super::super::project::Request::parse(r#"{"boardId":"board","id":"file","operation":"open","format":"ora"}"#).unwrap();
        assert_eq!(h.project_export(&request).unwrap(), b"PK\x03\x04\0");
        let generation = h.project_generation(&request).unwrap();
        let out = h.project_import(&request, generation, b"PK\x03\x04*").unwrap();
        assert_eq!(out["committed"], true);
        assert_eq!(out["modules"][0]["state"], 42);
        assert_eq!(h.project_export(&request).unwrap(), b"PK\x03\x04*");

        begin(&mut h); // Even reopening the same board invalidates the pending picker.
        call(&mut h, create);
        assert!(h.project_import(&request, generation, b"PK\x03\x04*").is_err());
        assert_eq!(h.project_export(&request).unwrap(), b"PK\x03\x04\0");
        call(&mut h, json!({"op":"action","boardId":"board","id":"file","action":"close"}));
        assert!(h.project_generation(&request).is_err());
    }

    #[test]
    fn catalog_and_snapshot_are_read_only_and_invalid_addition_does_not_block_sibling() {
        let mut h = Host::new();
        let catalog = call(&mut h, json!({"op":"catalog"}));
        let raster = catalog["kinds"]
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["kind"] == "raster_editor")
            .expect("built-in raster editor in catalog");
        assert_eq!(raster["trust"], "builtin_native");
        begin(&mut h);
        create(&mut h, "one");
        let before = create(&mut h, "two");
        let snapshot = call(&mut h, json!({"op":"snapshot","boardId":"board"}));
        assert_eq!(snapshot["committed"], false);
        assert_eq!(snapshot["modules"], before["modules"]);
        let mut modules = before["modules"].clone();
        modules[0]["state"] = json!({"invalid": true});
        let view = call(&mut h, json!({"op":"open","boardId":"board",
            "modules":modules,"moduleLinks":[],"assets":{}}));
        assert_eq!(view["modules"], modules);
        assert!(view["views"][0]["view"].is_null());
        assert_eq!(view["views"][1]["view"]["component"], "raster_editor");
    }
    #[test]
    fn only_registered_bundles_keep_overlay_views_when_minimized() {
        use crate::modules::{NativeBundle, raster_editor, register_modules};

        fn some_extension() -> super::super::registry::ModuleType {
            let mut module = raster_editor::module_type();
            module.kind = "example_extension";
            module
        }

        let mut registry = ModuleRegistry::default();
        let overlays = register_modules(
            &mut registry,
            [
                NativeBundle::new(some_extension, "", ""),
                // A duplicate compiled-in kind must not override its inline policy.
                NativeBundle::new(raster_editor::module_type, "", ""),
            ],
        );
        assert_eq!(overlays, BTreeSet::from(["example_extension"]));
        let mut h = Host::with_registry(registry, overlays);
        let catalog = call(&mut h, json!({"op":"catalog"}));
        assert_eq!(
            catalog["kinds"].as_array().unwrap().iter().find(|t| t["kind"] == "example_extension").unwrap()["presentation"],
            "overlay"
        );

        begin(&mut h);
        create(&mut h, "inline");
        call(
            &mut h,
            json!({"op":"create","boardId":"board","kind":"example_extension","id":"overlay","pos":{"x":200.,"y":100.}}),
        );
        for id in ["inline", "overlay"] {
            call(&mut h, json!({"op":"action","boardId":"board","id":id,"action":"minimize"}));
        }
        let snapshot = call(&mut h, json!({"op":"snapshot","boardId":"board"}));
        assert_eq!(snapshot["views"][0]["presentation"], "inline");
        assert!(snapshot["views"][0]["view"].is_null());
        assert_eq!(snapshot["views"][1]["presentation"], "overlay");
        assert!(snapshot["views"][1]["view"].is_object());
        assert_eq!(snapshot["modules"][1]["mode"], "Minimized");
        assert_eq!(snapshot["committed"], false);
        assert!(snapshot["modules"][1].get("presentation").is_none());
    }
    #[test]
    fn text_add_is_rejected_before_allocating_over_the_board_budget() {
        let mut h = Host::new();
        begin(&mut h);
        create(&mut h, "drawing");
        let entry = &mut h.entries[0];
        entry.window = None; // enough saved metadata for the preflight
        entry.saved.kind = "fls_editor".into();
        entry.saved.state = json!({"width":512,"height":384,"layers":[]});
        let mut peer = entry.saved.clone();
        peer.id = ModuleId("budget".into());
        peer.kind = "raster_editor".into();
        peer.state = json!({"width":2048,"height":2048,"layers":vec![Value::Null;12]});
        h.entries.push(Entry { saved: peer, window: None, opaque: None });
        let result = h.handle(
            &json!({"op":"command","boardId":"board","id":"drawing","name":"text_add","data":{}}).to_string()
        );
        // A missing module would produce a different error if preflight were bypassed.
        assert_eq!(result.unwrap_err(), "Слишком много растровых слоёв на одной доске");
    }

    #[test]
    fn native_png_port_to_note_issues_only_a_granted_local_copy() {
        use sha2::{Digest,Sha256};
        use crate::canvas::registry::{ModuleType,factory};
        use crate::canvas::binary::BinaryAssets;
        struct Sender(ModuleId, bool, bool);
        impl Sender {
            fn pixel() -> Vec<u8> { STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").unwrap() }
            fn png_id() -> String { format!("fls_{:x}",Sha256::digest(Self::pixel())) }
        }
        impl CanvasModule for Sender {
            fn id(&self)->ModuleId{self.0.clone()}
            fn title(&self)->&str{"Synthetic native sender"}
            fn update(&mut self,c:&AppContext) {
                if c.events.iter().any(|e|matches!(e,UiEvent::Command{name,..} if name=="publish")) {self.1=true;self.2=true;}
            }
            fn ui(&mut self,_:&mut Ui,_:Rect,_:f32){}
            fn serialize(&self)->Value{Value::Null}
            fn deserialize(id:ModuleId,_:u32,_:Value)->Result<Self,ModuleError>{Ok(Self(id,false,false))}
            fn ports(&self)->Vec<Port>{vec![Port{key:"image_out".into(),label:"PNG".into(),direction:Direction::Output,payload:PayloadKind::RasterPng}]}
            fn take_asset_writes(&mut self)->Vec<(String,Vec<u8>)>{if std::mem::take(&mut self.1){vec![(Self::png_id(),Self::pixel())]}else{vec![]}}
            fn take_outputs(&mut self)->Vec<PortOutput>{if std::mem::take(&mut self.2){vec![PortOutput{port_key:"image_out".into(),value:Payload::RasterPng{asset_id:Self::png_id()}}]}else{vec![]}}
        }
        let mut registry=ModuleRegistry::default();
        registry.register(ModuleType{kind:"native_fixture",title:"PNG",version:1,factory:factory::<Sender>}).unwrap();
        let mut host=Host::with_registry(registry,BTreeSet::new());
        let pool=BinaryAssets::default();host.binary=Some(pool.clone());
        begin(&mut host);
        call(&mut host,json!({"op":"create","boardId":"board","kind":"native_fixture","id":"sender","pos":{"x":200,"y":100}}));
        let send=json!({"op":"command","boardId":"board","id":"sender","name":"publish","data":{}});
        let id=Sender::png_id();
        let path=format!("note-images/board/{id}");
        let no_link=call(&mut host,send.clone());
        assert_eq!(no_link["noteOutputs"],json!([]));assert!(pool.image(&path).is_none());
        call(&mut host,json!({"op":"link","boardId":"board","from":{"module_id":"sender","port_key":"image_out"},"to":{"module_id":"note","port_key":"note-image"}}));
        let sent=call(&mut host,send);
        assert_eq!(sent["noteOutputs"],json!([{"id":"note","kind":"note-image","asset_id":id,"source":format!("./{path}")}]));
        assert!(!sent.to_string().contains("base64"));
        call(&mut host,json!({"op":"action","boardId":"board","id":"sender","action":"close"}));
        assert_eq!(&*pool.image(&path).unwrap(),Sender::pixel().as_slice());
        assert!(pool.image(&format!("canvas-assets/board/{id}")).is_none());
        assert!(pool.image(&format!("note-images/other/{id}")).is_none());
    }

    #[test]
    fn corner_controls_precede_both_resize_edges() {
        let mut h = Host::new();
        begin(&mut h);
        create(&mut h, "one");
        let w = h.w_mut(0).unwrap();
        let cam = Camera {
            pan: Vec2::default(),
            zoom: 1.0,
        };
        let viewport = Rect {
            pos: Vec2::default(),
            size: Vec2 { x: 1500., y: 1000. },
        };
        assert_eq!(
            w.hit(Vec2 { x: 849., y: 100. }, cam, viewport),
            Some(Hit::Controls)
        );
        assert!(matches!(
            w.hit(Vec2 { x: 849., y: 150. }, cam, viewport),
            Some(Hit::Resize(_))
        ));
    }
    #[test]
    fn remove_one_instance_keeps_sibling_data_and_unrelated_links() {
        let mut h = Host::new();
        begin(&mut h);
        create(&mut h, "gone");
        let before = create(&mut h, "kept")["modules"][1].clone();
        for from in ["gone", "kept"] {
            call(&mut h, json!({"op":"link", "boardId":"board",
                "from":{"module_id":from,"port_key":"image_out"},
                "to":{"module_id":"note","port_key":"note-image"}}));
        }
        let removed = call(&mut h, json!({"op":"action","boardId":"board","id":"gone","action":"close"}));
        assert_eq!(removed["committed"], true);
        assert_eq!(removed["modules"], json!([before]));
        assert_eq!(removed["moduleLinks"], json!([{
            "from":{"module_id":"kept","port_key":"image_out"},
            "to":{"module_id":"note","port_key":"note-image"}
        }]));
        let snapshot = call(&mut h, json!({"op":"snapshot","boardId":"board"}));
        assert_eq!(snapshot["modules"], removed["modules"]);
        assert_eq!(snapshot["moduleLinks"], removed["moduleLinks"]);
    }
    #[test]
    fn body_pointer_commits_once_and_png_survives_reload() {
        let mut h = Host::new();
        begin(&mut h);
        create(&mut h, "one");
        let down = json!({"op":"pointer","boardId":"board","id":"one","phase":"down","pointerId":9,"points":[{"x":21,"y":21,"pressure":1}]});
        let start = call(&mut h, down.clone());
        assert_eq!(start["committed"], false);
        assert!(h.handle(&down.to_string()).is_err());
        let res = call(
            &mut h,
            json!({"op":"pointer","boardId":"board","id":"one","phase":"up","pointerId":9,"points":[{"x":55,"y":55,"pressure":1}]}),
        );
        assert_eq!(res["committed"], true);
        assert!(res["assets"].as_object().is_some_and(|o| !o.is_empty()));
        let mut reopened = Host::new();
        let view = call(
            &mut reopened,
            json!({"op":"open","boardId":"board","modules":res["modules"],
            "moduleLinks":res["moduleLinks"],"assets":res["assets"]}),
        );
        assert_eq!(
            res["views"][0]["view"]["props"]["preview_png"],
            view["views"][0]["view"]["props"]["preview_png"]
        );
        let links = call(
            &mut h,
            json!({"op":"link","boardId":"board","from":{"module_id":"one","port_key":"image_out"},"to":{"module_id":"note","port_key":"note-image"}}),
        );
        assert_eq!(links["moduleLinks"].as_array().unwrap().len(), 1);
        let sent = call(
            &mut h,
            json!({"op":"command","boardId":"board","id":"one","name":"export_png","data":{}}),
        );
        assert_eq!(sent["noteOutputs"][0]["id"], "note");
        assert!(
            sent["noteOutputs"][0]["png"]
                .as_str()
                .unwrap()
                .starts_with("data:image/png;base64,")
        );
    }
}
