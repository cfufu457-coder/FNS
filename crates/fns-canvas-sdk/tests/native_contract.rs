//! A consumer of the public SDK may provide a statically compiled factory. The
//! registry does not let serialized data invent another factory or a trust level.
use fns_canvas_sdk::{
    AppContext, CanvasModule, ModuleError, ModuleId, ModuleRegistry, ModuleType, Port, Rect,
    TrustLevel, Ui, registry::factory,
};
use serde_json::{Value, json};

struct Example(ModuleId);
impl CanvasModule for Example {
    fn id(&self) -> ModuleId {
        self.0.clone()
    }
    fn title(&self) -> &str {
        "Example"
    }
    fn update(&mut self, _: &AppContext) {}
    fn ui(&mut self, ui: &mut Ui, _: Rect, _: f32) {
        ui.mount("sample", Value::Null);
    }
    fn ports(&self) -> Vec<Port> {
        Vec::new()
    }
    fn serialize(&self) -> Value {
        Value::Null
    }
    fn deserialize(id: ModuleId, _: u32, _: Value) -> Result<Self, ModuleError> {
        Ok(Self(id))
    }
}

#[test]
fn registered_rust_module_uses_shared_contract_and_has_native_origin() {
    let descriptor = ModuleType {
        kind: "sample",
        title: "Example",
        version: 1,
        factory: factory::<Example>,
    };
    assert_eq!(descriptor.trust_level(), TrustLevel::BuiltinNative);
    let mut registry = ModuleRegistry::default();
    registry.register(descriptor).unwrap();
    let id = ModuleId("window-1".to_string());
    let mut module = registry.new_instance("sample", id.clone()).unwrap();
    module.update(&AppContext::default());
    let mut ui = Ui::default();
    module.ui(
        &mut ui,
        Rect {
            pos: Default::default(),
            size: Default::default(),
        },
        1.0,
    );
    assert_eq!(ui.view.unwrap().component, "sample");
    assert_eq!(
        registry
            .restore("sample", id.clone(), 1, module.serialize())
            .unwrap()
            .id(),
        id
    );
    assert!(
        registry
            .restore("third_party", id, 1, json!({"trust": "builtin_native"}))
            .is_err()
    );
    assert_eq!(
        serde_json::to_value(TrustLevel::SandboxedWasm).unwrap(),
        "sandboxed_wasm"
    );
}
