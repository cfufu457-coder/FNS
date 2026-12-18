//! Trusted built-in additions; the host and core board do not depend on their implementations.
pub mod raster_editor;

use crate::canvas::registry::ModuleRegistry;

pub fn register_builtins(registry: &mut ModuleRegistry) {
    for module in [raster_editor::module_type()] {
        if let Err(error) = registry.register(module) {
            eprintln!("FNS: extension not registered: {error}");
        }
    }
}
