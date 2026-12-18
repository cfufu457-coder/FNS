//! Trusted built-in additions; the host and core board do not depend on their implementations.
pub mod raster_editor;

use crate::canvas::registry::ModuleRegistry;

pub fn register_builtins(registry: &mut ModuleRegistry) {
    for module in std::iter::once(raster_editor::module_type()).chain(trusted_bundles().into_iter().map(|b|(b.factory)())) {
        if let Err(error) = registry.register(module) {
            eprintln!("FNS: extension not registered: {error}");
        }
    }
}

/// Only compiled application code may supply these bundles. Never use a
/// workspace file, imported HTML or external archive as a source of scripts.
pub struct NativeBundle {
    factory: fn() -> crate::canvas::registry::ModuleType,
    js: &'static str,
    css: &'static str,
}
impl NativeBundle {
    pub const fn new(factory:fn()->crate::canvas::registry::ModuleType, js:&'static str, css:&'static str)->Self {
        Self{factory,js,css}
    }
}
pub fn trusted_bundles() -> Vec<NativeBundle> {
    vec![
        // FNS_TRUSTED_BUNDLES: downstream composition only
    ]
}
pub fn document(base:&'static str)->&'static str{
    use base64::{engine::general_purpose::STANDARD,Engine};
    use sha2::{Sha256,Digest};
    use std::sync::OnceLock;
    static PAGE:OnceLock<String>=OnceLock::new();
    if trusted_bundles().is_empty(){return base}
    PAGE.get_or_init(||{
        let mut doc=base.to_owned();
        for bundle in trusted_bundles() {
            assert!(!bundle.js.to_ascii_lowercase().contains("</script")&&!bundle.css.to_ascii_lowercase().contains("</style"));
            let hash=STANDARD.encode(Sha256::digest(bundle.js.as_bytes()));
            doc=doc.replacen("script-src ", &format!("script-src 'sha256-{hash}' "), 1);
            doc=doc.replacen("</head>", &format!("<style>{}</style><script>{}</script></head>",bundle.css,bundle.js), 1);
        }
        assert!(doc.len()<2*1024*1024,"FNS compiled page exceeds size budget");
        doc
    })
}
