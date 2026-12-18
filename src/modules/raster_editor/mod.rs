//! Native FNS canvas module. The WebView sends bounded edits, not the document.
//! Serialized state contains immutable, opaque PNG asset references, never
//! image bytes or external URLs. PNGs are hosted by the canvas workspace.
mod brush;
mod history;
mod layers;
mod selection;

use crate::canvas::{
    module::{
        AppContext, CanvasModule, Direction, ModuleError, ModuleId, Payload, PayloadKind, Phase,
        Port, PortOutput, Rect, Ui, UiEvent, Vec2,
    },
    registry::{ModuleType, factory},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use brush::{Brush, StrokePoint, apply_stroke};
use history::{Direction as HistoryDirection, History, apply_tiles, diff_tiles};
use image::{
    ExtendedColorType, ImageEncoder, ImageFormat, ImageReader, Limits, RgbaImage,
    codecs::png::PngEncoder,
    imageops::{FilterType, resize},
};
use layers::{BlendMode, RasterLayer, composite, rgba_len};
use selection::Selection;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    io::Cursor,
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

const KIND: &str = "raster_editor";
const TITLE: &str = "Рисование";
const VERSION: u32 = 1;
const PORT_IN: &str = "image_in";
const PORT_OUT: &str = "image_out";
const DEFAULT_W: u32 = 640;
const DEFAULT_H: u32 = 420;
const HISTORY_BYTES: usize = 48 * 1024 * 1024;
const HISTORY_ENTRIES: usize = 96;
// The workspace stores actual image files. Limit an individual image and
// staged transaction payload independently of how compressible blank layers are.

const MAX_INPUT_PNG_BYTES: usize = 6 * 1024 * 1024;
const MAX_PNG_BYTES: usize = 4 * 1024 * 1024;
const MAX_PENDING_BYTES: usize = 64 * 1024 * 1024;
const MAX_PENDING_WRITES: usize = 24;
const MAX_POINTS: usize = 8192;
const PREVIEW_EDGE: u32 = 640;
const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";

pub fn module_type() -> ModuleType {
    ModuleType {
        kind: KIND,
        title: TITLE,
        version: VERSION,
        factory: factory::<RasterEditorModule>,
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Blend {
    #[default]
    Normal,
    Multiply,
    Screen,
}
impl From<Blend> for BlendMode {
    fn from(value: Blend) -> Self {
        match value {
            Blend::Normal => Self::Normal,
            Blend::Multiply => Self::Multiply,
            Blend::Screen => Self::Screen,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct LayerInfo {
    id: String,
    name: String,
    visible: bool,
    opacity: u8,
    blend: Blend,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    asset_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct BrushInfo {
    diameter: f32,
    hardness: f32,
    opacity: f32,
    color: [u8; 4],
    erase: bool,
}
impl Default for BrushInfo {
    fn default() -> Self {
        Self {
            diameter: 12.0,
            hardness: 0.9,
            opacity: 1.0,
            color: [56, 22, 107, 255],
            erase: false,
        }
    }
}
impl BrushInfo {
    fn native(&self) -> Result<Brush, String> {
        if !(0.5..=512.0).contains(&self.diameter)
            || !(0.0..=1.0).contains(&self.hardness)
            || !(0.0..=1.0).contains(&self.opacity)
        {
            return Err("Некорректные настройки кисти".into());
        }
        Ok(Brush {
            diameter: self.diameter,
            hardness: self.hardness,
            opacity: self.opacity,
            color: self.color,
            erase: self.erase,
        })
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Point {
    x: f32,
    y: f32,
    #[serde(default = "one")]
    pressure: f32,
}
fn one() -> f32 {
    1.0
}
impl From<Point> for StrokePoint {
    fn from(p: Point) -> Self {
        Self {
            x: p.x,
            y: p.y,
            pressure: p.pressure,
        }
    }
}

#[derive(Clone)]
struct Edit {
    layers: Vec<LayerInfo>,
    active: String,
    selection: Option<Selection>,
}
impl Edit {
    fn weight(&self) -> usize {
        std::mem::size_of::<Self>()
            + self.active.len()
            + self
                .layers
                .iter()
                .map(|l| {
                    std::mem::size_of::<LayerInfo>()
                        + l.id.len()
                        + l.name.len()
                        + l.asset_id.as_deref().map_or(0, str::len)
                })
                .sum::<usize>()
            + self.selection.as_ref().map_or(0, |m| m.as_bytes().len())
    }
    fn same(&self, b: &Self) -> bool {
        self.layers == b.layers
            && self.active == b.active
            && self.selection.as_ref().map(Selection::as_bytes)
                == b.selection.as_ref().map(Selection::as_bytes)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Stored {
    width: u32,
    height: u32,
    layers: Vec<LayerInfo>,
    active_layer: String,
    brush: BrushInfo,
    next_layer: u32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Dimensions {
    width: u32,
    height: u32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LayerId {
    id: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Add {
    #[serde(default)]
    name: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LayerUpdate {
    id: String,
    name: Option<String>,
    visible: Option<bool>,
    opacity: Option<u8>,
    blend: Option<Blend>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LayerMove {
    id: String,
    to: usize,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stroke {
    points: Vec<Point>,
    brush: Option<BrushInfo>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Lasso {
    points: Vec<Point>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SelectionRect {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Offset {
    dx: i32,
    dy: i32,
}
fn arg<T: DeserializeOwned>(data: &Value) -> Result<T, String> {
    T::deserialize(data).map_err(|_| "Некорректные параметры рисования".into())
}
fn layer_name(name: &str) -> Result<String, String> {
    let n = name.trim();
    if n.is_empty() || n.len() > 160 || n.chars().any(|c| c.is_control()) {
        Err("Некорректное имя слоя".into())
    } else {
        Ok(n.into())
    }
}
pub fn valid_asset_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}
fn fresh_asset_id() -> String {
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let seq = SERIAL.fetch_add(1, Ordering::Relaxed);
    format!("raster-v1-{time:032x}-{seq:016x}")
}
fn validate_infos(w: u32, h: u32, infos: &[LayerInfo], active: &str) -> Result<(), String> {
    let bytes = rgba_len(w, h)?;
    if infos.is_empty()
        || infos.len() > layers::MAX_LAYERS
        || bytes
            .checked_mul(infos.len())
            .is_none_or(|n| n > layers::MAX_LAYER_BYTES)
    {
        return Err("Превышен лимит слоёв или памяти холста".into());
    }
    let mut ids = std::collections::BTreeSet::new();
    for l in infos {
        if l.id.len() > 64
            || !valid_asset_id(&l.id)
            || !ids.insert(l.id.as_str())
            || l.asset_id.as_deref().is_some_and(|s| !valid_asset_id(s))
        {
            return Err("Некорректные ссылки слоёв".into());
        }
        layer_name(&l.name)?;
    }
    if !ids.contains(active) {
        return Err("Активный слой не существует".into());
    }
    Ok(())
}
fn encode(w: u32, h: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    if rgba.len() != rgba_len(w, h)? {
        return Err("Некорректный растр PNG".into());
    }
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(rgba, w, h, ExtendedColorType::Rgba8)
        .map_err(|_| "Не удалось записать PNG".to_owned())?;
    if bytes.len() > MAX_PNG_BYTES {
        return Err("PNG превышает допустимый размер".into());
    }
    Ok(bytes)
}
fn decode(bytes: &[u8]) -> Result<RgbaImage, String> {
    if !bytes.starts_with(PNG_MAGIC)
        || bytes.get(8..16) != Some(b"\0\0\0\rIHDR")
        || bytes.len() > MAX_INPUT_PNG_BYTES
    {
        return Err("Повреждён PNG или превышен допустимый размер".into());
    }
    let w = u32::from_be_bytes(bytes.get(16..20).ok_or("Неполный PNG")?.try_into().unwrap());
    let h = u32::from_be_bytes(bytes.get(20..24).ok_or("Неполный PNG")?.try_into().unwrap());
    rgba_len(w, h)?;
    let mut reader = ImageReader::with_format(Cursor::new(bytes), ImageFormat::Png);
    let mut limits = Limits::default();
    limits.max_image_width = Some(w);
    limits.max_image_height = Some(h);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let image = reader
        .decode()
        .map_err(|_| "Не удалось прочитать PNG".to_owned())?
        .into_rgba8();
    if image.dimensions() != (w, h) {
        return Err("Размер PNG не совпадает с заголовком".into());
    }
    Ok(image)
}

struct NativePointer {
    id: u32,
    points: Vec<Point>,
}
pub struct RasterEditorModule {
    id: ModuleId,
    width: u32,
    height: u32,
    brush: BrushInfo,
    next_layer: u32,
    state: Edit,
    pixels: Vec<RasterLayer>,
    history: History<Edit>,
    writes: Vec<(String, Vec<u8>)>,
    asset_allowance: Option<usize>,
    outputs: Vec<PortOutput>,
    needs_hydrate: bool,
    pointer: Option<NativePointer>,
    logical: Vec2,
    preview_dirty: bool,
    preview_revision: u64,
    preview_png: Option<String>,
    last_export_asset_id: Option<String>,
    message: Option<String>,
}
impl RasterEditorModule {
    fn initial(id: ModuleId) -> Result<Self, String> {
        Self::from_stored(
            id,
            Stored {
                width: DEFAULT_W,
                height: DEFAULT_H,
                brush: BrushInfo::default(),
                next_layer: 2,
                layers: vec![LayerInfo {
                    id: "layer1".into(),
                    name: "Слой 1".into(),
                    visible: true,
                    opacity: 255,
                    blend: Blend::Normal,
                    asset_id: None,
                }],
                active_layer: "layer1".into(),
            },
        )
    }
    fn from_stored(id: ModuleId, s: Stored) -> Result<Self, String> {
        validate_infos(s.width, s.height, &s.layers, &s.active_layer)?;
        s.brush.native()?;
        if s.next_layer == 0 {
            return Err("Недопустимый номер слоя".into());
        }
        let needs_hydrate = s.layers.iter().any(|l| l.asset_id.is_some());
        // Defer all pixel allocation when references must be loaded by the host.
        let mut pixels = Vec::new();
        if !needs_hydrate {
            for l in &s.layers {
                pixels.push(Self::layer(s.width, s.height, l, None)?);
            }
        }
        Ok(Self {
            id,
            width: s.width,
            height: s.height,
            brush: s.brush,
            next_layer: s.next_layer,
            state: Edit {
                layers: s.layers,
                active: s.active_layer,
                selection: None,
            },
            pixels,
            history: History::new(HISTORY_BYTES, HISTORY_ENTRIES),
            writes: Vec::new(),
            asset_allowance: None,
            outputs: Vec::new(),
            needs_hydrate,
            pointer: None,
            logical: Vec2::default(),
            preview_dirty: true,
            preview_revision: 0,
            preview_png: None,
            last_export_asset_id: None,
            message: None,
        })
    }
    fn layer(
        w: u32,
        h: u32,
        info: &LayerInfo,
        bytes: Option<Vec<u8>>,
    ) -> Result<RasterLayer, String> {
        let mut l = match bytes {
            Some(pixels) if pixels.len() == rgba_len(w, h)? => RasterLayer {
                id: info.id.clone(),
                name: info.name.clone(),
                visible: info.visible,
                opacity: info.opacity,
                blend: info.blend.into(),
                pixels,
            },
            Some(_) => return Err("Размер растра слоя не совпадает с холстом".into()),
            None => RasterLayer::empty(info.id.clone(), info.name.clone(), w, h)?,
        };
        Self::apply_info(&mut l, info);
        Ok(l)
    }
    fn apply_info(l: &mut RasterLayer, info: &LayerInfo) {
        l.name.clone_from(&info.name);
        l.visible = info.visible;
        l.opacity = info.opacity;
        l.blend = info.blend.into();
    }
    fn ready(&self) -> Result<(), String> {
        if self.needs_hydrate {
            Err("Сначала загрузите ресурсы проекта".into())
        } else {
            Ok(())
        }
    }
    fn active(&self) -> Result<&RasterLayer, String> {
        self.pixels
            .iter()
            .find(|l| l.id == self.state.active)
            .filter(|l| l.visible)
            .ok_or_else(|| "Выберите видимый слой".into())
    }
    fn check_write(&self, n: usize) -> Result<(), String> {
        if self.asset_allowance.is_some_and(|available| n > available) {
            return Err("Не хватает места для PNG на этой доске".into());
        }
        if self.writes.len() >= MAX_PENDING_WRITES
            || self.writes.iter().map(|(_, b)| b.len()).sum::<usize>() + n > MAX_PENDING_BYTES
        {
            Err("Хранилище не успело записать предыдущие изменения".into())
        } else {
            Ok(())
        }
    }
    fn stage_write(&mut self, write: (String, Vec<u8>)) {
        if let Some(available) = self.asset_allowance.as_mut() {
            *available -= write.1.len();
        }
        self.writes.push(write);
    }
    fn allocate_id(&self) -> Result<(String, u32), String> {
        let mut n = self.next_layer;
        for _ in 0..=layers::MAX_LAYERS {
            let id = format!("layer{n}");
            n = n.checked_add(1).ok_or("Закончились номера слоёв")?;
            if !self.state.layers.iter().any(|l| l.id == id) {
                return Ok((id, n));
            }
        }
        Err("Закончились номера слоёв".into())
    }
    fn add_layer(&mut self, name: Option<String>, bytes: Option<Vec<u8>>) -> Result<(), String> {
        if self.state.layers.len() >= layers::MAX_LAYERS
            || rgba_len(self.width, self.height)?.saturating_mul(self.state.layers.len() + 1)
                > layers::MAX_LAYER_BYTES
        {
            return Err("Достигнут предел слоёв или памяти".into());
        }
        let (id, number) = self.allocate_id()?;
        let name =
            layer_name(&name.unwrap_or_else(|| format!("Слой {}", self.state.layers.len() + 1)))?;
        let mut next = self.state.clone();
        next.layers.push(LayerInfo {
            id: id.clone(),
            name,
            blend: Blend::Normal,
            opacity: 255,
            visible: true,
            asset_id: None,
        });
        next.active = id.clone();
        // Allocate a transparent layer before publishing metadata, so failures
        // cannot leave history pointing at a half-created drawing layer.
        let bytes = match bytes {
            Some(v) => v,
            None => Self::layer(self.width, self.height, next.layers.last().unwrap(), None)?.pixels,
        };
        self.commit(next, Some((id, bytes)))?;
        self.next_layer = number;
        Ok(())
    }
    fn commit(
        &mut self,
        mut after: Edit,
        replacement: Option<(String, Vec<u8>)>,
    ) -> Result<(), String> {
        validate_infos(self.width, self.height, &after.layers, &after.active)?;
        let mut tiles = Vec::new();
        let mut staged = None;
        if let Some((id, pixels)) = &replacement {
            if pixels.len() != rgba_len(self.width, self.height)? {
                return Err("Размер растра слоя не совпадает с холстом".into());
            }
            let before = self
                .pixels
                .iter()
                .find(|l| &l.id == id)
                .map(|l| l.pixels.as_slice());
            let layer = after
                .layers
                .iter_mut()
                .find(|l| &l.id == id)
                .ok_or("Слой не найден")?;
            if before != Some(pixels.as_slice()) {
                tiles.extend(diff_tiles(
                    id,
                    self.width,
                    self.height,
                    before,
                    Some(pixels),
                )?);
                if pixels.iter().any(|&v| v != 0) {
                    let bytes = encode(self.width, self.height, pixels)?;
                    self.check_write(bytes.len())?;
                    let key = fresh_asset_id();
                    layer.asset_id = Some(key.clone());
                    staged = Some((key, bytes));
                } else {
                    layer.asset_id = None;
                }
            }
        }
        for removed in self
            .pixels
            .iter()
            .filter(|l| !after.layers.iter().any(|b| b.id == l.id))
        {
            tiles.extend(diff_tiles(
                &removed.id,
                self.width,
                self.height,
                Some(&removed.pixels),
                None,
            )?);
        }
        if tiles.is_empty() && self.state.same(&after) {
            return Ok(());
        }
        let total = self.state.weight() + after.weight();
        if !self.history.can_fit(total, &tiles)
            || !self
                .history
                .push(self.state.clone(), after.clone(), total, tiles)
        {
            return Err("Изменение не помещается в историю отмены".into());
        }
        let changed = self.state.layers != after.layers || replacement.is_some();
        let mut prior = std::mem::take(&mut self.pixels);
        let mut replacement = replacement;
        self.pixels = after
            .layers
            .iter()
            .map(|info| {
                let exists = prior.iter().position(|v| v.id == info.id);
                let pi = exists.map(|i| prior.swap_remove(i));
                let new = if replacement.as_ref().is_some_and(|v| v.0 == info.id) {
                    replacement.take().map(|v| v.1)
                } else {
                    None
                };
                let mut l = if let Some(mut item) = pi {
                    if let Some(bytes) = new {
                        item.pixels = bytes;
                    }
                    item
                } else {
                    RasterLayer {
                        id: info.id.clone(),
                        name: String::new(),
                        visible: true,
                        opacity: 255,
                        blend: info.blend.into(),
                        pixels: new.expect("new layer has staged pixels"),
                    }
                };
                Self::apply_info(&mut l, info);
                l
            })
            .collect();
        self.state = after;
        if let Some(write) = staged {
            self.stage_write(write);
        }
        if changed {
            self.preview_dirty = true;
        }
        Ok(())
    }
    fn change_selection(&mut self, mask: Option<Selection>) -> Result<(), String> {
        let mut after = self.state.clone();
        after.selection = mask;
        self.commit(after, None)
    }
    fn stroke(&mut self, points: Vec<Point>, brush: Option<BrushInfo>) -> Result<(), String> {
        if points.is_empty() || points.len() > MAX_POINTS {
            return Err("Неподдерживаемая длина мазка".into());
        }
        let brush = brush.as_ref().unwrap_or(&self.brush).native()?;
        let active = self.active()?;
        let id = active.id.clone();
        let mut pixels = active.pixels.clone();
        let points: Vec<StrokePoint> = points.into_iter().map(Into::into).collect();
        if apply_stroke(
            &mut pixels,
            self.width,
            self.height,
            &points,
            &brush,
            self.state.selection.as_ref().map(Selection::as_bytes),
        )? {
            self.commit(self.state.clone(), Some((id, pixels)))?;
        }
        Ok(())
    }
    fn modify_selected_pixels(&mut self, shift: Option<Offset>) -> Result<(), String> {
        let mask = self.state.selection.as_ref().ok_or("Нет выделения")?;
        let active = self.active()?;
        let id = active.id.clone();
        let mut pixels = active.pixels.clone();
        let mut after = self.state.clone();
        if let Some(Offset { dx, dy }) = shift {
            mask.move_pixels(&mut pixels, dx, dy)?;
            after.selection = Some(mask.moved(dx, dy));
        } else {
            mask.cut(&mut pixels)?;
        }
        self.commit(after, Some((id, pixels)))
    }
    fn export(&mut self) -> Result<(), String> {
        let rgba = composite(self.width, self.height, &self.pixels)?;
        let bytes = encode(self.width, self.height, &rgba)?;
        self.check_write(bytes.len())?;
        let key = fresh_asset_id();
        self.last_export_asset_id = Some(key.clone());
        self.stage_write((key.clone(), bytes));
        self.outputs.push(PortOutput {
            port_key: PORT_OUT.into(),
            value: Payload::RasterPng { asset_id: key },
        });
        Ok(())
    }
    fn import(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.ready()?;
        if self.state.layers.len() >= layers::MAX_LAYERS
            || rgba_len(self.width, self.height)?.saturating_mul(self.state.layers.len() + 1)
                > layers::MAX_LAYER_BYTES
        {
            return Err("Достигнут предел слоёв или памяти".into());
        }
        let raw = decode(bytes)?;
        let scale = (self.width as f64 / raw.width() as f64)
            .min(self.height as f64 / raw.height() as f64)
            .min(1.0);
        let img = if scale < 1.0 {
            resize(
                &raw,
                ((raw.width() as f64 * scale).round() as u32).max(1),
                ((raw.height() as f64 * scale).round() as u32).max(1),
                FilterType::Lanczos3,
            )
        } else {
            raw
        };
        let mut result = RgbaImage::new(self.width, self.height);
        image::imageops::replace(
            &mut result,
            &img,
            ((self.width - img.width()) / 2).into(),
            ((self.height - img.height()) / 2).into(),
        );
        self.add_layer(Some("Импорт PNG".into()), Some(result.into_raw()))
    }
    fn traverse_history(&mut self, redo: bool) -> Result<(), String> {
        let entry = if redo {
            self.history.peek_redo()
        } else {
            self.history.peek_undo()
        };
        let Some(entry) = entry else {
            return Ok(());
        };
        let (target, direction) = if redo {
            (&entry.after, HistoryDirection::After)
        } else {
            (&entry.before, HistoryDirection::Before)
        };
        let mut target = target.clone();
        validate_infos(self.width, self.height, &target.layers, &target.active)?;
        let mut prepared = Vec::new();
        let mut staged = Vec::new();
        // Preflight/create only changed layers. No failed history item may
        // advance the timeline or reopen an obsolete storage version.
        let mut bytes = 0;
        for info in &mut target.layers {
            let existing = self.pixels.iter().find(|l| l.id == info.id);
            if existing.is_none() || entry.tiles.iter().any(|t| t.layer == info.id) {
                let mut layer = Self::layer(
                    self.width,
                    self.height,
                    info,
                    existing.map(|l| l.pixels.clone()),
                )?;
                apply_tiles(
                    &info.id,
                    self.width,
                    self.height,
                    &mut layer.pixels,
                    &entry.tiles,
                    direction,
                )?;
                // Old assets can be garbage-collected once their revision
                // leaves the saved workspace. Re-encode restored pixels under
                // a fresh immutable ID, before committing any metadata.
                if layer.pixels.iter().any(|&v| v != 0) {
                    let png = encode(self.width, self.height, &layer.pixels)?;
                    bytes += png.len();
                    let key = fresh_asset_id();
                    info.asset_id = Some(key.clone());
                    staged.push((key, png));
                } else {
                    info.asset_id = None;
                }
                prepared.push(layer);
            } else {
                info.asset_id = self
                    .state
                    .layers
                    .iter()
                    .find(|l| l.id == info.id)
                    .and_then(|l| l.asset_id.clone());
            }
        }
        if !staged.is_empty() {
            self.check_write(bytes)?;
            if self.writes.len() + staged.len() > MAX_PENDING_WRITES {
                return Err("Слишком много PNG для записи".into());
            }
        }
        if redo {
            self.history.commit_redo();
        } else {
            self.history.commit_undo();
        }
        let mut old = std::mem::take(&mut self.pixels);
        self.pixels = target
            .layers
            .iter()
            .map(|info| {
                let mut l = if let Some(i) = prepared.iter().position(|l| l.id == info.id) {
                    prepared.swap_remove(i)
                } else {
                    let i = old
                        .iter()
                        .position(|l| l.id == info.id)
                        .expect("unchanged history layer");
                    old.swap_remove(i)
                };
                Self::apply_info(&mut l, info);
                l
            })
            .collect();
        self.state = target;
        for write in staged {
            self.stage_write(write);
        }
        self.preview_dirty = true;
        Ok(())
    }
    fn configure(&mut self, d: Dimensions) -> Result<(), String> {
        rgba_len(d.width, d.height)?;
        if (d.width, d.height) == (self.width, self.height) {
            return Ok(());
        }
        if self.state.layers.len() != 1
            || self.state.layers[0].asset_id.is_some()
            || self.state.selection.is_some()
            || !self.history.is_empty()
        {
            return Err("Размер можно сменить на новом пустом холсте".into());
        }
        let layer = Self::layer(d.width, d.height, &self.state.layers[0], None)?;
        self.width = d.width;
        self.height = d.height;
        self.pixels = vec![layer];
        self.preview_dirty = true;
        Ok(())
    }
    fn command(&mut self, name: &str, data: &Value) -> Result<(), String> {
        self.ready()?;
        self.pointer = None;
        match name {
            "set_document" => self.configure(arg(data)?),
            "set_brush" => {
                let b: BrushInfo = arg(data)?;
                b.native()?;
                self.brush = b;
                Ok(())
            }
            "stroke" => {
                let Stroke { points, brush } = arg(data)?;
                self.stroke(points, brush)
            }
            "layer_add" => {
                let Add { name } = if data.is_null() {
                    Add { name: None }
                } else {
                    arg(data)?
                };
                self.add_layer(name, None)
            }
            "layer_select" => {
                let LayerId { id } = arg(data)?;
                if !self.state.layers.iter().any(|l| l.id == id) {
                    return Err("Слой не найден".into());
                }
                self.state.active = id;
                Ok(())
            }
            "layer_update" => {
                let p: LayerUpdate = arg(data)?;
                let mut after = self.state.clone();
                let l = after
                    .layers
                    .iter_mut()
                    .find(|l| l.id == p.id)
                    .ok_or("Слой не найден")?;
                if let Some(n) = p.name {
                    l.name = layer_name(&n)?;
                }
                if let Some(n) = p.visible {
                    l.visible = n;
                }
                if let Some(n) = p.opacity {
                    l.opacity = n;
                }
                if let Some(n) = p.blend {
                    l.blend = n;
                }
                self.commit(after, None)
            }
            "layer_move" => {
                let LayerMove { id, to } = arg(data)?;
                let mut after = self.state.clone();
                let from = after
                    .layers
                    .iter()
                    .position(|l| l.id == id)
                    .ok_or("Слой не найден")?;
                if to >= after.layers.len() {
                    return Err("Некорректная позиция слоя".into());
                }
                let l = after.layers.remove(from);
                after.layers.insert(to, l);
                self.commit(after, None)
            }
            "layer_remove" => {
                let LayerId { id } = arg(data)?;
                let mut after = self.state.clone();
                if after.layers.len() <= 1 {
                    return Err("На холсте должен остаться один слой".into());
                }
                let pos = after
                    .layers
                    .iter()
                    .position(|l| l.id == id)
                    .ok_or("Слой не найден")?;
                after.layers.remove(pos);
                if after.active == id {
                    after.active = after.layers[pos.min(after.layers.len() - 1)].id.clone();
                }
                self.commit(after, None)
            }
            "selection_rect" => {
                let r: SelectionRect = arg(data)?;
                if ![r.x0, r.y0, r.x1, r.y1].iter().all(|v| v.is_finite()) {
                    return Err("Некорректное выделение".into());
                }
                self.change_selection(Some(Selection::rect(
                    self.width,
                    self.height,
                    r.x0.floor() as i32,
                    r.y0.floor() as i32,
                    r.x1.floor() as i32,
                    r.y1.floor() as i32,
                )?))
            }
            "selection_lasso" => {
                let Lasso { points } = arg(data)?;
                if points.len() > MAX_POINTS {
                    return Err("Превышено число точек выделения".into());
                }
                let coords = points.into_iter().map(|p| (p.x, p.y)).collect::<Vec<_>>();
                self.change_selection(Some(Selection::lasso(self.width, self.height, &coords)?))
            }
            "selection_all" => {
                self.change_selection(Some(Selection::all(self.width, self.height)?))
            }
            "selection_clear" => self.change_selection(None),
            "selection_invert" => {
                let mut mask = self
                    .state
                    .selection
                    .clone()
                    .unwrap_or(Selection::all(self.width, self.height)?);
                mask.invert();
                self.change_selection(Some(mask))
            }
            "selection_cut" => self.modify_selected_pixels(None),
            "selection_move" => self.modify_selected_pixels(Some(arg(data)?)),
            "undo" => self.traverse_history(false),
            "redo" => self.traverse_history(true),
            "export_png" => self.export(),
            _ => Err("Неизвестная команда рисования".into()),
        }
    }
    fn pointer_event(
        &mut self,
        id: u32,
        phase: Phase,
        local: Vec2,
        pressure: f32,
    ) -> Result<(), String> {
        self.ready()?;
        if phase == Phase::Cancel {
            if self.pointer.as_ref().is_some_and(|p| p.id == id) {
                self.pointer = None;
            }
            return Ok(());
        }
        if !local.finite() {
            return Ok(());
        }
        let sx = if self.logical.x > 0.0 {
            self.width as f32 / self.logical.x
        } else {
            1.0
        };
        let sy = if self.logical.y > 0.0 {
            self.height as f32 / self.logical.y
        } else {
            1.0
        };
        let point = Point {
            x: local.x * sx,
            y: local.y * sy,
            pressure: if (0.0..=1.0).contains(&pressure) {
                pressure
            } else {
                1.0
            },
        };
        match phase {
            Phase::Down if self.pointer.is_none() => {
                self.pointer = Some(NativePointer {
                    id,
                    points: vec![point],
                })
            }
            Phase::Move | Phase::Up if self.pointer.as_ref().is_some_and(|p| p.id == id) => {
                let pointer = self.pointer.as_mut().unwrap();
                if pointer.points.len() < MAX_POINTS
                    && pointer
                        .points
                        .last()
                        .is_none_or(|p| p.x != point.x || p.y != point.y)
                {
                    pointer.points.push(point);
                }
                if phase == Phase::Up {
                    let points = self.pointer.take().unwrap().points;
                    self.stroke(points, None)?;
                }
            }
            _ => {}
        }
        Ok(())
    }
    fn update_preview(&mut self) -> Result<(), String> {
        if self.needs_hydrate || !self.preview_dirty {
            return Ok(());
        }
        let rgba = composite(self.width, self.height, &self.pixels)?;
        let img = RgbaImage::from_raw(self.width, self.height, rgba)
            .ok_or("Некорректный растр документа")?;
        let edge = img.width().max(img.height());
        let img = if edge > PREVIEW_EDGE {
            resize(
                &img,
                (img.width() * PREVIEW_EDGE / edge).max(1),
                (img.height() * PREVIEW_EDGE / edge).max(1),
                FilterType::Triangle,
            )
        } else {
            img
        };
        self.preview_png = Some(STANDARD.encode(encode(img.width(), img.height(), img.as_raw())?));
        self.preview_revision = self.preview_revision.saturating_add(1);
        self.preview_dirty = false;
        Ok(())
    }
}

impl CanvasModule for RasterEditorModule {
    fn id(&self) -> ModuleId {
        self.id.clone()
    }
    fn title(&self) -> &str {
        TITLE
    }
    fn update(&mut self, ctx: &AppContext) {
        self.asset_allowance = ctx.asset_write_budget;
        if !ctx.inputs.is_empty() || !ctx.events.is_empty() {
            self.message = None;
        }
        for input in ctx.inputs.iter().take(16) {
            if input.port_key != PORT_IN {
                continue;
            }
            if let Payload::RasterPng { asset_id } = &input.value {
                let result = ctx
                    .asset_inputs
                    .iter()
                    .find(|(id, _)| id == asset_id)
                    .ok_or_else(|| "PNG не найден в хранилище".to_owned())
                    .and_then(|(_, bytes)| self.import(bytes));
                if let Err(e) = result {
                    self.message = Some(e);
                }
            }
        }
        for event in ctx.events.iter().take(MAX_POINTS + 2) {
            let result = match event {
                UiEvent::Command { name, data } => self.command(name, data),
                UiEvent::Pointer {
                    id,
                    phase,
                    local,
                    pressure,
                } => self.pointer_event(*id, *phase, *local, *pressure),
            };
            if let Err(error) = result {
                self.message = Some(error);
            }
        }
        self.asset_allowance = None;
    }
    fn ui(&mut self, ui: &mut Ui, rect: Rect, zoom: f32) {
        self.logical = if zoom.is_finite() && zoom > 0.0 {
            Vec2 {
                x: rect.size.x / zoom,
                y: rect.size.y / zoom,
            }
        } else {
            Vec2::default()
        };
        if let Err(error) = self.update_preview() {
            self.message = Some(error);
        }
        let layers: Vec<_> = self
            .state
            .layers
            .iter()
            .map(|l| {
                json!({
                    "id":l.id,"name":l.name,"visible":l.visible,"opacity":l.opacity,"blend":l.blend
                })
            })
            .collect();
        let mut selection = Value::Null;
        let mut selection_rows: Option<Vec<[u32; 3]>> = None;
        if let Some(mask) = self.state.selection.as_ref() {
            let (width, height) = (mask.width(), mask.height());
            let mut rows = Vec::new();
            let mut bounds = (width, height, 0, 0);
            let mut overflow = false;
            for (y, line) in mask.as_bytes().chunks_exact(width as usize).enumerate() {
                let mut x = 0usize;
                while x < line.len() {
                    if line[x] == 0 {
                        x += 1;
                        continue;
                    }
                    let start = x;
                    while x < line.len() && line[x] != 0 {
                        x += 1;
                    }
                    let (u, v, y) = (start as u32, x as u32, y as u32);
                    bounds = (
                        bounds.0.min(u),
                        bounds.1.min(y),
                        bounds.2.max(v),
                        bounds.3.max(y + 1),
                    );
                    if rows.len() < 6000 {
                        rows.push([y, u, v]);
                    } else {
                        overflow = true;
                    }
                }
            }
            if bounds.0 < bounds.2 && bounds.1 < bounds.3 {
                selection = json!({"x0":bounds.0,"y0":bounds.1,"x1":bounds.2,"y1":bounds.3});
            }
            if !overflow {
                selection_rows = Some(rows);
            }
        }
        ui.mount(KIND,json!({
            "width":self.width,"height":self.height,"layers":layers,
            "active_layer":self.state.active,"brush":self.brush,"selection_active":self.state.selection.is_some(),"selection":selection,"selection_rows":selection_rows,
            "can_undo":self.history.can_undo(),"can_redo":self.history.can_redo(),
            "preview_revision":self.preview_revision,"preview_png":self.preview_png,
            "last_export_asset_id":self.last_export_asset_id,"message":self.message
        }));
    }
    fn ports(&self) -> Vec<Port> {
        vec![
            Port {
                key: PORT_IN.into(),
                label: "Вход PNG".into(),
                direction: Direction::Input,
                payload: PayloadKind::RasterPng,
            },
            Port {
                key: PORT_OUT.into(),
                label: "Выход PNG".into(),
                direction: Direction::Output,
                payload: PayloadKind::RasterPng,
            },
        ]
    }
    fn serialize(&self) -> Value {
        json!({
            "width":self.width,"height":self.height,"layers":self.state.layers,
            "active_layer":self.state.active,"brush":self.brush,"next_layer":self.next_layer
        })
    }
    fn deserialize(id: ModuleId, version: u32, state: Value) -> Result<Self, ModuleError> {
        match version {
            0 if state.is_null() => Self::initial(id),
            VERSION => Self::from_stored(id, arg(&state)?),
            _ => Err("Неподдерживаемая версия модуля рисования".into()),
        }
    }
    fn hydrate(&mut self, assets: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<(), ModuleError> {
        if !self.needs_hydrate {
            return Ok(());
        }
        let mut restored = Vec::with_capacity(self.state.layers.len());
        for l in &self.state.layers {
            let pixels = if let Some(id) = &l.asset_id {
                let b = assets(id).ok_or("Исходный PNG слоя отсутствует")?;
                let img = decode(&b)?;
                if img.dimensions() != (self.width, self.height) {
                    return Err("Сохранённый PNG слоя имеет другой размер".into());
                }
                Some(img.into_raw())
            } else {
                None
            };
            restored.push(Self::layer(self.width, self.height, l, pixels)?);
        }
        self.pixels = restored;
        self.needs_hydrate = false;
        self.preview_dirty = true;
        Ok(())
    }
    fn take_asset_writes(&mut self) -> Vec<(String, Vec<u8>)> {
        std::mem::take(&mut self.writes)
    }
    fn take_outputs(&mut self) -> Vec<PortOutput> {
        std::mem::take(&mut self.outputs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::canvas::module::PortInput;
    use std::collections::BTreeMap;

    fn editor() -> RasterEditorModule {
        let mut m = RasterEditorModule::deserialize(ModuleId("test-editor".into()), 0, Value::Null)
            .unwrap();
        m.command("set_document", &json!({"width":16,"height":12}))
            .unwrap();
        m
    }
    fn strong(erase: bool) -> Value {
        json!({"diameter":5.0,"hardness":1.0,"opacity":1.0,"color":[200,20,90,255],"erase":erase})
    }
    fn paint(m: &mut RasterEditorModule, erase: bool, x: f32, y: f32) {
        m.command(
            "stroke",
            &json!({"points":[{"x":x,"y":y,"pressure":1.0}],"brush":strong(erase)}),
        )
        .unwrap();
    }
    fn px(m: &RasterEditorModule, x: usize, y: usize) -> [u8; 4] {
        let b = composite(m.width, m.height, &m.pixels).unwrap();
        b[(y * m.width as usize + x) * 4..][..4].try_into().unwrap()
    }
    #[test]
    fn versioned_png_assets_reload_exact_and_output_is_typed() {
        let mut m = editor();
        paint(&mut m, false, 4.5, 4.5);
        assert_eq!(px(&m, 4, 4), [200, 20, 90, 255]);
        let first = m.serialize();
        let id = first["layers"][0]["asset_id"].as_str().unwrap().to_owned();
        assert!(valid_asset_id(&id));
        assert!(first["layers"][0].get("pixels").is_none());
        let mut bytes: BTreeMap<_, _> = m.take_asset_writes().into_iter().collect();
        assert_eq!(
            decode(&bytes[&id]).unwrap().get_pixel(4, 4).0,
            [200, 20, 90, 255]
        );
        paint(&mut m, true, 4.5, 4.5);
        assert_eq!(px(&m, 4, 4), [0, 0, 0, 0]);
        assert_ne!(
            m.serialize()["layers"][0]["asset_id"].as_str(),
            Some(id.as_str())
        );
        m.command("undo", &Value::Null).unwrap();
        assert_eq!(px(&m, 4, 4), [200, 20, 90, 255]);
        let undone = m.serialize();
        let restored_id = undone["layers"][0]["asset_id"].as_str().unwrap().to_owned();
        assert_ne!(restored_id, id);
        assert!(m.writes.iter().any(|(id, _)| id == &restored_id));
        m.command("export_png", &Value::Null).unwrap();
        let output = m.take_outputs();
        assert_eq!(output.len(), 1);
        assert_eq!(output[0].port_key, PORT_OUT);
        let Payload::RasterPng { asset_id } = output[0].value.clone() else {
            panic!("expected typed PNG")
        };
        assert_ne!(asset_id, id);
        bytes.extend(m.take_asset_writes());
        assert_eq!(bytes[&asset_id], bytes[&id]);
        assert_eq!(bytes[&restored_id], bytes[&id]);
        bytes.remove(&id); // As if the host discarded the old image revision.
        let mut reloaded =
            RasterEditorModule::deserialize(ModuleId("r".into()), 1, undone.clone()).unwrap();
        assert!(reloaded.hydrate(&|_| None).is_err());
        assert!(reloaded.pixels.is_empty());
        reloaded.hydrate(&|id| bytes.get(id).cloned()).unwrap();
        assert_eq!(reloaded.serialize(), undone);
        assert_eq!(px(&reloaded, 4, 4), [200, 20, 90, 255]);
    }
    #[test]
    fn accepts_png_from_port_and_rejects_bad_assets_without_document_change() {
        let image = encode(2, 2, &[90, 140, 220, 200].repeat(4)).unwrap();
        let mut m = editor();
        m.update(&AppContext {
            inputs: vec![PortInput {
                port_key: PORT_IN.into(),
                value: Payload::RasterPng {
                    asset_id: "import".into(),
                },
            }],
            asset_inputs: vec![("import".into(), image)],
            ..Default::default()
        });
        assert_eq!(m.pixels.len(), 2);
        assert_eq!(px(&m, 7, 5), [90, 140, 220, 200]);
        assert_eq!(px(&m, 0, 0), [0, 0, 0, 0]);
        let good = m.serialize();
        m.update(&AppContext {
            inputs: vec![PortInput {
                port_key: PORT_IN.into(),
                value: Payload::RasterPng {
                    asset_id: "broken".into(),
                },
            }],
            asset_inputs: vec![("broken".into(), b"not a PNG".to_vec())],
            ..Default::default()
        });
        assert_eq!(m.serialize(), good);
        assert!(m.message.is_some());
        m.command("undo", &Value::Null).unwrap();
        assert_eq!(m.pixels.len(), 1);
        m.command("redo", &Value::Null).unwrap();
        assert_eq!(m.pixels.len(), 2);
        assert_ne!(
            m.serialize()["layers"][1]["asset_id"],
            good["layers"][1]["asset_id"]
        );
        assert_eq!(px(&m, 7, 5), [90, 140, 220, 200]);
    }
    #[test]
    fn selection_constrains_paint_and_moving_layers_preserves_history() {
        let mut m = editor();
        m.command("selection_rect", &json!({"x0":2,"y0":2,"x1":4,"y1":4}))
            .unwrap();
        paint(&mut m, false, 4.5, 4.5);
        assert_eq!(px(&m, 4, 4), [200, 20, 90, 255]);
        assert_eq!(px(&m, 5, 4), [0, 0, 0, 0]);
        m.command("selection_move", &json!({"dx":3,"dy":0}))
            .unwrap();
        assert_eq!(px(&m, 4, 4), [0, 0, 0, 0]);
        assert_eq!(px(&m, 7, 4), [200, 20, 90, 255]);
        m.command("undo", &Value::Null).unwrap();
        assert_eq!(px(&m, 4, 4), [200, 20, 90, 255]);
        m.command("layer_add", &Value::Null).unwrap();
        m.command("layer_move", &json!({"id":"layer2","to":0}))
            .unwrap();
        assert_eq!(m.state.layers[0].id, "layer2");
        m.command("layer_remove", &json!({"id":"layer1"})).unwrap();
        assert_eq!(px(&m, 4, 4), [0, 0, 0, 0]);
        m.command("undo", &Value::Null).unwrap();
        assert_eq!(px(&m, 4, 4), [200, 20, 90, 255]);
    }
    #[test]
    fn invalid_reference_and_event_leave_pixels_and_metadata_unchanged() {
        let mut m = editor();
        paint(&mut m, false, 6.5, 4.5);
        let valid = m.serialize();
        for unsafe_id in [
            "../other",
            "C:\\folder",
            "https://example.invalid/x",
            "../../red.png",
        ] {
            let mut bad = valid.clone();
            bad["layers"][0]["asset_id"] = json!(unsafe_id);
            assert!(RasterEditorModule::deserialize(ModuleId("early".into()), 1, bad).is_err());
        }
        let count = m.history.len();
        m.update(&AppContext {
            events: vec![UiEvent::Command {
                name: "stroke".into(),
                data: json!({"points":[{"x":0.0,"y":0.0,"pressure":3.0}]}),
            }],
            ..Default::default()
        });
        assert!(m.message.is_some());
        assert_eq!(m.serialize(), valid);
        assert_eq!(m.history.len(), count);
    }
    #[test]
    fn host_byte_budget_rejects_changes_without_losing_existing_history() {
        let mut m = editor();
        paint(&mut m, false, 4.5, 4.5);
        m.take_asset_writes();
        let before = m.serialize();
        let history = m.history.len();
        let bytes = m.pixels[0].pixels.clone();
        let stroke = UiEvent::Command {
            name: "stroke".into(),
            data: json!({"points":[{"x":8,"y":7,"pressure":1.0}]}),
        };
        m.update(&AppContext {
            events: vec![stroke],
            asset_write_budget: Some(1),
            ..Default::default()
        });
        assert!(
            m.message
                .as_ref()
                .is_some_and(|m| m.contains("Не хватает места"))
        );
        assert_eq!(m.serialize(), before);
        assert_eq!(m.history.len(), history);
        assert!(m.take_asset_writes().is_empty());
        assert_eq!(m.pixels[0].pixels, bytes);
    }
}
