//! FNS canvas contracts shared by trusted, compiled-in modules and host-side
//! adapters. The Rust trait is not a WASM wire ABI. A future adapter must marshal
//! validated data; guest modules do not receive host pointers, callbacks or the
//! original `AppContext`. Package inspection is offline and cannot execute code.
#![forbid(unsafe_code)]

pub mod manifest;
pub mod module;
#[cfg(feature = "package-inspection")]
pub mod package;
pub mod registry;
pub mod resource;
#[cfg(feature = "package-inspection")]
pub mod signature;

pub use manifest::{Permission, PermissionGrants, PluginManifest};
pub use module::*;
pub use registry::{ModuleRegistry, ModuleType, TrustLevel};
pub use resource::{
    BudgetViolation, InvalidResourceLimit, ResourceLimitOverrides, ResourceLimits, SandboxState,
    SandboxVisibility,
};
