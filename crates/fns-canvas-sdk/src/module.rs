use serde::{Deserialize, Serialize};
use serde_json::Value;

// The board's ID allocator supplies these stable IDs. Port keys are stable per
// module type and never depend on the title or the port's position in a list.
#[derive(Clone, Debug, Eq, Hash, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ModuleId(pub String);

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}
impl Vec2 {
    pub fn finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub pos: Vec2,
    pub size: Vec2,
}
impl Rect {
    pub fn contains(self, p: Vec2) -> bool {
        p.finite()
            && p.x >= self.pos.x
            && p.y >= self.pos.y
            && p.x < self.pos.x + self.size.x
            && p.y < self.pos.y + self.size.y
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub enum Direction {
    Input,
    Output,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub enum PayloadKind {
    RasterPng,
    Text,
    Slide,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Port {
    pub key: String,
    pub label: String,
    pub direction: Direction,
    pub payload: PayloadKind,
}
impl Port {
    pub fn connects_to(&self, input: &Self) -> bool {
        self.direction == Direction::Output
            && input.direction == Direction::Input
            && self.payload == input.payload
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Endpoint {
    pub module_id: ModuleId,
    pub port_key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    // Opaque local asset ID: not a path, data URL, network URL or pixel buffer.
    RasterPng { asset_id: String },
    Text(String),
    Slide { asset_id: String },
}
impl Payload {
    pub fn kind(&self) -> PayloadKind {
        match self {
            Self::RasterPng { .. } => PayloadKind::RasterPng,
            Self::Text(_) => PayloadKind::Text,
            Self::Slide { .. } => PayloadKind::Slide,
        }
    }
}
#[derive(Clone, Debug)]
pub struct PortInput {
    pub port_key: String,
    pub value: Payload,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Down,
    Move,
    Up,
    Cancel,
}
#[derive(Clone, Debug)]
pub enum UiEvent {
    Pointer {
        id: u32,
        phase: Phase,
        local: Vec2,
        pressure: f32,
    },
    Command {
        name: String,
        data: Value,
    },
}
#[derive(Default)]
pub struct AppContext {
    pub elapsed_ms: u64,
    pub inputs: Vec<PortInput>,
    pub asset_inputs: Vec<(String, Vec<u8>)>,
    pub asset_write_budget: Option<usize>,
    pub events: Vec<UiEvent>,
}

#[derive(Serialize)]
pub struct View {
    pub component: String,
    pub props: Value,
}
#[derive(Default)]
pub struct Ui {
    pub view: Option<View>,
}
impl Ui {
    // Only browser-side components in a compiled allowlist can render this
    // descriptor. Props are data; no innerHTML, eval or untrusted scripts.
    pub fn mount(&mut self, component: &str, props: Value) {
        self.view = Some(View {
            component: component.into(),
            props,
        });
    }
}
#[derive(Clone, Debug)]
pub struct PortOutput {
    pub port_key: String,
    pub value: Payload,
}

pub type ModuleError = String;
pub trait CanvasModule {
    fn id(&self) -> ModuleId;
    fn title(&self) -> &str;
    fn update(&mut self, ctx: &AppContext);
    // rect is in viewport CSS pixels. Pointer local coordinates are logical
    // body units: (screen - rect.pos) / zoom, with zoom=1 when maximized.
    fn ui(&mut self, ui: &mut Ui, rect: Rect, zoom: f32);
    fn ports(&self) -> Vec<Port>;
    fn serialize(&self) -> Value;
    fn deserialize(id: ModuleId, version: u32, state: Value) -> Result<Self, ModuleError>
    where
        Self: Sized;
    fn hydrate(&mut self, _assets: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<(), ModuleError> {
        Ok(())
    }
    /// Optional project codecs for trusted native modules. The host owns the
    /// picker, limits and paths; the module only receives or returns bytes.
    fn project_formats(&self) -> &[&str] {
        &[]
    }
    /// On failure, leave the document and queued assets unchanged. Successful
    /// imports stage new durable assets via `take_asset_writes`.
    fn import_project(&mut self, _format: &str, _bytes: &[u8], _write_budget: usize) -> Result<(), ModuleError> {
        Err("Формат проекта не поддерживается".into())
    }
    fn export_project(&self, _format: &str) -> Result<Vec<u8>, ModuleError> {
        Err("Формат проекта не поддерживается".into())
    }
    fn take_asset_writes(&mut self) -> Vec<(String, Vec<u8>)> {
        Vec::new()
    }
    fn take_outputs(&mut self) -> Vec<PortOutput> {
        Vec::new()
    }
}
