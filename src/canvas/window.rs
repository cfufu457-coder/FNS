use super::module::{AppContext, CanvasModule, ModuleId, Port, PortOutput, Rect, Ui, Vec2};
use serde::{Deserialize, Serialize};

const MIN: Vec2 = Vec2 { x: 180.0, y: 120.0 };
const MAX: f32 = 4096.0;
const WORLD: f32 = 1_000_000.0;
const HEADER_PX: f32 = 30.0;
const RESIZE_PX: f32 = 7.0;
const CHROME_PX: f32 = 3.0 * 24.0;

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Camera {
    pub pan: Vec2,
    pub zoom: f32,
}
impl Camera {
    fn valid(self) -> bool {
        self.pan.finite() && self.zoom.is_finite() && self.zoom > 0.0
    }
    pub fn world(self, screen: Vec2) -> Vec2 {
        Vec2 {
            x: (screen.x - self.pan.x) / self.zoom,
            y: (screen.y - self.pan.y) / self.zoom,
        }
    }
    pub fn screen(self, world: Vec2) -> Vec2 {
        Vec2 {
            x: world.x * self.zoom + self.pan.x,
            y: world.y * self.zoom + self.pan.y,
        }
    }
}
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub enum Mode {
    Normal,
    Minimized,
    Maximized,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WindowCommand {
    Minimize,
    ToggleMaximize,
    Close,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WindowRequest {
    Changed,
    RemoveFromBoard,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Hit {
    Body,
    Header,
    Controls,
    Resize(Edges),
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Edges {
    pub left: bool,
    pub top: bool,
    pub right: bool,
    pub bottom: bool,
}

#[derive(Clone, Copy)]
struct Capture {
    id: u32,
    hit: Hit,
    from: Vec2,
    start: Rect,
    camera: Camera,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct WindowSnapshot {
    pub id: ModuleId,
    pub kind: String,
    pub version: u32,
    pub pos: Vec2,
    pub size: Vec2,
    pub mode: Mode,
    pub state: serde_json::Value,
}
pub struct CanvasWindow {
    module: Box<dyn CanvasModule>,
    pos: Vec2,
    size: Vec2,
    mode: Mode,
    capture: Option<Capture>,
}
impl CanvasWindow {
    pub fn new(module: Box<dyn CanvasModule>, pos: Vec2, size: Vec2) -> Result<Self, &'static str> {
        if !pos.finite()
            || pos.x.abs() > WORLD
            || pos.y.abs() > WORLD
            || !size.finite()
            || size.x < MIN.x
            || size.y < MIN.y
            || size.x > MAX
            || size.y > MAX
        {
            return Err("Invalid window geometry");
        }
        Ok(Self {
            module,
            pos,
            size,
            mode: Mode::Normal,
            capture: None,
        })
    }
    pub fn snapshot(&self, kind: &str, version: u32) -> WindowSnapshot {
        WindowSnapshot {
            id: self.module.id(),
            kind: kind.into(),
            version,
            pos: self.pos,
            size: self.size,
            mode: self.mode,
            state: self.module.serialize(),
        }
    }
    pub fn mode(&self) -> Mode {
        self.mode
    }
    pub fn id(&self) -> ModuleId {
        self.module.id()
    }
    pub fn title(&self) -> &str {
        self.module.title()
    }
    pub fn ports(&self) -> Vec<Port> {
        self.module.ports()
    }
    pub fn update(&mut self, ctx: &AppContext) {
        self.module.update(ctx);
    }
    pub fn supports_project(&self, format: &str) -> bool {
        self.module.project_formats().contains(&format)
    }
    pub fn import_project(&mut self, format: &str, bytes: &[u8], budget: usize) -> Result<(), String> {
        self.module.import_project(format, bytes, budget)
    }
    pub fn export_project(&self, format: &str) -> Result<Vec<u8>, String> {
        self.module.export_project(format)
    }
    pub fn take_asset_writes(&mut self) -> Vec<(String, Vec<u8>)> {
        self.module.take_asset_writes()
    }
    pub fn draw(&mut self, ui: &mut Ui, rect: Rect, zoom: f32) {
        self.module.ui(ui, rect, zoom);
    }
    pub fn restore(
        module: Box<dyn CanvasModule>,
        saved: &WindowSnapshot,
    ) -> Result<Self, &'static str> {
        let mut window = Self::new(module, saved.pos, saved.size)?;
        window.mode = saved.mode;
        Ok(window)
    }
    pub fn take_outputs(&mut self) -> Vec<PortOutput> {
        self.module.take_outputs()
    }
    pub fn command(&mut self, cmd: WindowCommand) -> WindowRequest {
        match cmd {
            WindowCommand::Minimize => self.set_minimized(self.mode != Mode::Minimized),
            WindowCommand::ToggleMaximize => self.toggle_maximized(),
            WindowCommand::Close => {
                self.capture = None;
                return WindowRequest::RemoveFromBoard;
            }
        }
        WindowRequest::Changed
    }
    pub fn set_mode(&mut self, mode: Mode) {
        self.capture = None;
        self.mode = mode;
    }
    pub fn set_minimized(&mut self, value: bool) {
        self.set_mode(if value { Mode::Minimized } else { Mode::Normal });
    }
    pub fn toggle_maximized(&mut self) {
        self.set_mode(if self.mode == Mode::Maximized {
            Mode::Normal
        } else {
            Mode::Maximized
        });
    }
    pub fn rect(&self, camera: Camera, viewport: Rect) -> Rect {
        if self.mode == Mode::Maximized {
            return viewport;
        }
        Rect {
            pos: camera.screen(self.pos),
            size: Vec2 {
                x: self.size.x * camera.zoom,
                y: if self.mode == Mode::Minimized {
                    HEADER_PX
                } else {
                    self.size.y * camera.zoom
                },
            },
        }
    }
    pub fn body(&self, camera: Camera, viewport: Rect) -> Option<Rect> {
        let r = self.rect(camera, viewport);
        if self.mode == Mode::Minimized || r.size.y <= HEADER_PX {
            return None;
        }
        Some(Rect {
            pos: Vec2 {
                x: r.pos.x,
                y: r.pos.y + HEADER_PX,
            },
            size: Vec2 {
                x: r.size.x,
                y: r.size.y - HEADER_PX,
            },
        })
    }
    pub fn hit(&self, p: Vec2, camera: Camera, viewport: Rect) -> Option<Hit> {
        let r = self.rect(camera, viewport);
        if !r.contains(p) || !viewport.contains(p) {
            return None;
        }
        let x = p.x - r.pos.x;
        let y = p.y - r.pos.y;
        let in_header = y < HEADER_PX;
        // Buttons include the outermost top/right pixel; resize never overlaps them.
        if in_header && x >= r.size.x - CHROME_PX {
            return Some(Hit::Controls);
        }
        if self.mode == Mode::Normal {
            let b = RESIZE_PX.min(r.size.x * 0.25).min(r.size.y * 0.25);
            let e = Edges {
                left: x < b,
                top: y < b,
                right: x >= r.size.x - b,
                bottom: y >= r.size.y - b,
            };
            if e.left || e.top || e.right || e.bottom {
                return Some(Hit::Resize(e));
            }
        }
        Some(if in_header { Hit::Header } else { Hit::Body })
    }
    // Called only for the topmost hit. A board-wide owner also prevents a
    // second finger, wheel-pan or pinch from hijacking this interaction.
    pub fn press(&mut self, id: u32, p: Vec2, camera: Camera, viewport: Rect) -> Option<Hit> {
        if self.capture.is_some() || !camera.valid() {
            return None;
        }
        let hit = self.hit(p, camera, viewport)?;
        self.capture = Some(Capture {
            id,
            hit,
            from: camera.world(p),
            start: Rect {
                pos: self.pos,
                size: self.size,
            },
            camera,
        });
        Some(hit)
    }
    pub fn owns_pointer(&self, id: u32) -> bool {
        self.capture.is_some_and(|c| c.id == id)
    }
    pub fn motion(&mut self, id: u32, p: Vec2) -> Option<Hit> {
        let c = self.capture.filter(|c| c.id == id)?;
        if !p.finite() {
            return Some(c.hit);
        }
        let to = c.camera.world(p);
        let dx = to.x - c.from.x;
        let dy = to.y - c.from.y;
        if !to.finite() || !dx.is_finite() || !dy.is_finite() {
            return Some(c.hit);
        }
        match c.hit {
            Hit::Header if self.mode != Mode::Maximized => {
                self.pos = Vec2 {
                    x: (c.start.pos.x + dx).clamp(-WORLD, WORLD),
                    y: (c.start.pos.y + dy).clamp(-WORLD, WORLD),
                };
            }
            Hit::Resize(e) => {
                let x = axis(c.start.pos.x, c.start.size.x, dx, MIN.x, e.left, e.right);
                let y = axis(c.start.pos.y, c.start.size.y, dy, MIN.y, e.top, e.bottom);
                self.pos = Vec2 { x: x.0, y: y.0 };
                self.size = Vec2 { x: x.1, y: y.1 };
            }
            _ => {}
        }
        Some(c.hit)
    }
    pub fn finish(&mut self, id: u32, canceled: bool) -> Option<Hit> {
        let c = self.capture.filter(|c| c.id == id)?;
        self.capture = None;
        if canceled {
            self.pos = c.start.pos;
            self.size = c.start.size;
        }
        Some(c.hit)
    }
    pub fn render(&mut self, ctx: &AppContext, ui: &mut Ui, camera: Camera, viewport: Rect) {
        self.module.update(ctx); // bounded work; jobs run outside the paint path
        ui.view = None;
        if let Some(rect) = self.body(camera, viewport) {
            self.module.ui(
                ui,
                rect,
                if self.mode == Mode::Maximized {
                    1.0
                } else {
                    camera.zoom
                },
            );
        }
    }
    // F3 adapter projects these primitives into a non-hit-testable DOM overlay.
    pub fn debug_geometry(&self, camera: Camera, viewport: Rect, cursor: Vec2) -> DebugGeometry {
        DebugGeometry {
            outer: self.rect(camera, viewport),
            body: self.body(camera, viewport),
            resize_band_px: if self.mode == Mode::Normal {
                RESIZE_PX
            } else {
                0.0
            },
            cursor_world: camera.world(cursor),
            hit: self.hit(cursor, camera, viewport),
        }
    }
}
fn axis(start: f32, size: f32, delta: f32, min: f32, first: bool, last: bool) -> (f32, f32) {
    if first {
        let right = start + size;
        let left = (start + delta).clamp((right - MAX).max(-WORLD), right - min);
        (left, right - left)
    } else if last {
        (start, (size + delta).clamp(min, MAX))
    } else {
        (start, size)
    }
}
#[derive(Debug)]
pub struct DebugGeometry {
    pub outer: Rect,
    pub body: Option<Rect>,
    pub resize_band_px: f32,
    pub cursor_world: Vec2,
    pub hit: Option<Hit>,
}
