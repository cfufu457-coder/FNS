use super::module::{CanvasModule, ModuleError, ModuleId};
use serde_json::Value;
use std::collections::BTreeMap;

/// Origin selected by the host, never read from a manifest or module snapshot.
/// A verified .fnsx remains sandboxed, regardless of signer or requested rights.
#[derive(Clone, Copy, Debug, Eq, PartialEq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum TrustLevel {
    BuiltinNative,
    SandboxedWasm,
}

/// A statically linked Rust entry point, not a path or a handle to native code.
pub type Factory = fn(ModuleId, u32, Value) -> Result<Box<dyn CanvasModule>, ModuleError>;

pub struct ModuleType {
    pub kind: &'static str,
    pub title: &'static str,
    pub version: u32,
    pub factory: Factory,
}
impl ModuleType {
    // All factories accepted by this registry come from native, compile-time
    // registration. An untrusted manifest has no conversion to ModuleType.
    pub fn trust_level(&self) -> TrustLevel {
        TrustLevel::BuiltinNative
    }
}

#[derive(Default)]
pub struct ModuleRegistry {
    types: BTreeMap<&'static str, ModuleType>,
}
impl ModuleRegistry {
    pub fn register(&mut self, info: ModuleType) -> Result<(), ModuleError> {
        if info.kind.is_empty() || info.version == 0 || self.types.contains_key(info.kind) {
            return Err(format!("Invalid or duplicate canvas module: {}", info.kind));
        }
        self.types.insert(info.kind, info);
        Ok(())
    }
    pub fn entries(&self) -> impl Iterator<Item = &ModuleType> {
        self.types.values()
    }
    pub fn new_instance(
        &self,
        kind: &str,
        id: ModuleId,
    ) -> Result<Box<dyn CanvasModule>, ModuleError> {
        self.instantiate(kind, id, 0, Value::Null) // version 0 means constructor defaults
    }
    pub fn restore(
        &self,
        kind: &str,
        id: ModuleId,
        version: u32,
        state: Value,
    ) -> Result<Box<dyn CanvasModule>, ModuleError> {
        if version == 0 {
            return Err("Missing saved module version".into());
        }
        self.instantiate(kind, id, version, state)
    }
    fn instantiate(
        &self,
        kind: &str,
        id: ModuleId,
        version: u32,
        state: Value,
    ) -> Result<Box<dyn CanvasModule>, ModuleError> {
        let t = self
            .types
            .get(kind)
            .ok_or_else(|| format!("Unknown module: {kind}"))?;
        if version > t.version {
            return Err(format!("Unsupported version {version} for {kind}"));
        }
        let expected = id.clone();
        let module = (t.factory)(id, version, state)?;
        if module.id() != expected {
            return Err("Factory changed module ID".into());
        }
        let mut keys = std::collections::HashSet::new();
        if module
            .ports()
            .into_iter()
            .any(|p| p.key.is_empty() || !keys.insert(p.key))
        {
            return Err(format!("Invalid or duplicate port key for {kind}"));
        }
        Ok(module)
    }
}
pub fn factory<T: CanvasModule + 'static>(
    id: ModuleId,
    version: u32,
    state: Value,
) -> Result<Box<dyn CanvasModule>, ModuleError> {
    Ok(Box::new(T::deserialize(id, version, state)?))
}
