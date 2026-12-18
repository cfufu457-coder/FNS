//! The manifest describes a request. Parsing, hashing, or signing never grants capabilities.
use semver::Version;
use serde::de::{Error as _, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

pub const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const MAX_PAYLOADS: usize = 127;

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize, Deserialize)]
pub enum Permission {
    #[serde(rename = "ports.raster_png")]
    PortsRasterPng,
    #[serde(rename = "assets.read_own")]
    AssetsReadOwn,
    #[serde(rename = "network")]
    Network,
    #[serde(rename = "background_tick")]
    BackgroundTick,
}

/// Host-owned effective grants. Not deserializable from a package.
#[derive(Default, Debug, Eq, PartialEq)]
pub struct PermissionGrants {
    granted: BTreeSet<Permission>,
    approved_domains: BTreeSet<String>,
}
impl PermissionGrants {
    pub fn allows(&self, permission: Permission) -> bool {
        self.granted.contains(&permission)
    }

    /// Only call with a host/user decision, never with the manifest list as the decision.
    /// A caller restoring an older approval must first authenticate the package identity,
    /// revision and requested scopes (including network destinations) in its own consent store.
    pub fn approved_subset(
        manifest: &PluginManifest,
        host_approved: impl IntoIterator<Item = Permission>,
    ) -> Result<Self, String> {
        Self::approved_with_domains(manifest, host_approved, std::iter::empty::<&str>())
    }

    /// The broker owns this value per package revision and instance. It cannot approve domains
    /// absent from the declaration, nor can a Network grant stand in for consent to a host.
    pub fn approved_with_domains<'a>(
        manifest: &PluginManifest,
        host_approved: impl IntoIterator<Item = Permission>,
        host_approved_domains: impl IntoIterator<Item = &'a str>,
    ) -> Result<Self, String> {
        let set: BTreeSet<_> = host_approved.into_iter().collect();
        if !set.is_subset(&manifest.permissions) {
            return Err("unrequested capability".into());
        }
        let mut domains = BTreeSet::new();
        for host in host_approved_domains {
            if !manifest.allowed_domains.contains(host)
                || !domain(host)
                || !domains.insert(host.to_owned())
            {
                return Err("unrequested or invalid network destination".into());
            }
        }
        if set.contains(&Permission::Network) == domains.is_empty() {
            return Err("network grant and explicit approved domains must agree".into());
        }
        Ok(Self {
            granted: set,
            approved_domains: domains,
        })
    }

    /// Host must still enforce HTTPS, redirect policy and resolved public-IP restrictions.
    pub fn allows_network_host(&self, canonical_host: &str) -> bool {
        self.allows(Permission::Network) && self.approved_domains.contains(canonical_host)
    }
}

#[derive(Debug, Eq, PartialEq)]
pub struct PluginManifest {
    pub format_version: u32,
    pub id: String,
    pub version: Version,
    /// A display label, not a verified publisher identity.
    pub author: String,
    pub min_fns_version: Version,
    pub permissions: BTreeSet<Permission>,
    pub allowed_domains: BTreeSet<String>,
    /// Digests bind individual payloads, not the manifest or detached signature itself.
    pub files: BTreeMap<String, String>,
}

// Parse directly from bytes. Do not first round-trip through serde_json::Value:
// that would collapse repeated object keys before the schema can reject them.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireManifest {
    format_version: u32,
    id: String,
    version: String,
    author: String,
    min_fns_version: String,
    #[serde(default)]
    permissions: Vec<Permission>,
    #[serde(default)]
    allowed_domains: Vec<String>,
    #[serde(deserialize_with = "file_map")]
    files: BTreeMap<String, String>,
}

fn file_map<'de, D>(de: D) -> Result<BTreeMap<String, String>, D::Error>
where
    D: Deserializer<'de>,
{
    struct FileMap;
    impl<'de> Visitor<'de> for FileMap {
        type Value = BTreeMap<String, String>;
        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("a map of unique payload names to lowercase SHA-256 digests")
        }
        fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<Self::Value, A::Error> {
            let mut out = BTreeMap::new();
            while let Some((key, hash)) = a.next_entry::<String, String>()? {
                validate_payload_path(&key).map_err(A::Error::custom)?;
                if hash.len() != 64
                    || !hash
                        .bytes()
                        .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
                {
                    return Err(A::Error::custom("invalid SHA-256 digest"));
                }
                if out.len() >= MAX_PAYLOADS || out.insert(key, hash).is_some() {
                    return Err(A::Error::custom("duplicate file path or too many payloads"));
                }
            }
            Ok(out)
        }
    }
    de.deserialize_map(FileMap)
}

fn label(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 63
        && b[0].is_ascii_alphanumeric()
        && b[b.len() - 1].is_ascii_alphanumeric()
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}
fn valid_id(id: &str) -> bool {
    id.len() <= 128
        && id.contains('.')
        && id
            .split('.')
            .all(|s| label(s) && s.as_bytes()[0].is_ascii_lowercase())
}

/// Network scopes are exact canonical DNS hostnames only. This is not a DNS/public-IP check;
/// the eventual broker must validate the resolved address and each redirect at connect time.
fn domain(s: &str) -> bool {
    let Some((_, suffix)) = s.rsplit_once('.') else {
        return false;
    };
    if s.len() > 253 || !s.split('.').all(label) {
        return false;
    }
    if !(suffix.len() >= 2
        && (suffix.bytes().all(|c| c.is_ascii_lowercase()) || suffix.starts_with("xn--")))
    {
        return false;
    }
    !matches!(
        suffix,
        "localhost"
            | "local"
            | "localdomain"
            | "lan"
            | "internal"
            | "intranet"
            | "corp"
            | "home"
            | "onion"
            | "test"
            | "example"
            | "invalid"
            | "alt"
            | "arpa"
    )
}

fn portable_segment(s: &str) -> bool {
    if s.is_empty()
        || s.len() > 64
        || !s.as_bytes()[0].is_ascii_alphanumeric()
        || !s
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-' || c == b'_')
    {
        return false;
    }
    let device_no = |prefix| {
        s.strip_prefix(prefix)
            .is_some_and(|tail| tail.len() == 1 && tail.as_bytes()[0].is_ascii_digit())
    };
    !matches!(s, "nul" | "prn" | "aux" | "con") && !device_no("com") && !device_no("lpt")
}

/// Fixed entry points and a deliberately narrow/portable v1 UI payload set. Never normalize
/// a lossy slash/escape/case form; competing names must not resolve to the same resource.
pub fn validate_payload_path(path: &str) -> Result<(), String> {
    if path == "module.wasm" {
        return Ok(());
    }
    let Some(relative) = path.strip_prefix("ui/") else {
        return Err("unknown payload type".into());
    };
    let mut parts = relative.rsplit('/');
    let Some((stem, ext)) = parts.next().and_then(|s| s.rsplit_once('.')) else {
        return Err("invalid UI filename".into());
    };
    if path.len() > 240
        || !matches!(ext, "html" | "css" | "js")
        || !portable_segment(stem)
        || !parts.all(portable_segment)
    {
        return Err("invalid UI payload path".into());
    }
    Ok(())
}

fn version(s: &str) -> Result<Version, String> {
    if s.len() > 96 {
        return Err("SemVer string too long".into());
    }
    Version::parse(s).map_err(|_| "expected a SemVer version".into())
}

impl PluginManifest {
    pub fn parse(raw: &[u8]) -> Result<Self, String> {
        if raw.len() > MAX_MANIFEST_BYTES {
            return Err("manifest exceeds 64 KiB".into());
        }
        let m: WireManifest =
            serde_json::from_slice(raw).map_err(|e| format!("invalid manifest: {e}"))?;
        if m.format_version != 1 {
            return Err("unsupported manifest format".into());
        }
        if !valid_id(&m.id) {
            return Err("invalid module id".into());
        }
        // Bidi controls, invisibles and manual line breaks can disguise text on consent screens.
        if m.author.is_empty() || m.author.len() > 160 || m.author.trim() != m.author || m.author.chars().any(|c| c.is_control() || matches!(c,'\u{061c}'|'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}')) { return Err("invalid author label".into()); }
        if !m.files.contains_key("module.wasm") || !m.files.contains_key("ui/index.html") {
            return Err("missing module.wasm or ui/index.html".into());
        }
        let permissions: BTreeSet<_> = m.permissions.iter().copied().collect();
        if permissions.len() != m.permissions.len() {
            return Err("duplicate permission".into());
        }
        let mut allowed_domains = BTreeSet::new();
        for host in m.allowed_domains {
            if allowed_domains.len() >= 32 || !domain(&host) || !allowed_domains.insert(host) {
                return Err("invalid, duplicate or excessive network scope".into());
            }
        }
        if permissions.contains(&Permission::Network) == allowed_domains.is_empty() {
            return Err("network requires explicit domains; domains require network".into());
        }
        Ok(Self {
            format_version: m.format_version,
            id: m.id,
            version: version(&m.version)?,
            author: m.author,
            min_fns_version: version(&m.min_fns_version)?,
            permissions,
            allowed_domains,
            files: m.files,
        })
    }

    pub fn supports_host(&self, host: &Version) -> bool {
        !host.cmp_precedence(&self.min_fns_version).is_lt()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn base() -> Value {
        json!({"format_version":1,"id":"org.example.paint","version":"1.0.0-beta.1+rev","author":"Тест","min_fns_version":"4.0.5+build1","files":{"ui/index.html":"0".repeat(64),"module.wasm":"f".repeat(64)}})
    }
    fn parse(v: &Value) -> Result<PluginManifest, String> {
        PluginManifest::parse(&serde_json::to_vec(v).unwrap())
    }
    #[test]
    fn exact_schema_minimum_version_and_closed_defaults() {
        let p = parse(&base()).unwrap();
        assert_eq!(p.version.pre.as_str(), "beta.1");
        assert!(p.permissions.is_empty() && p.allowed_domains.is_empty());
        assert!(!PermissionGrants::default().allows(Permission::PortsRasterPng));
        assert!(p.supports_host(&Version::parse("4.0.5+different").unwrap()));
        assert!(!p.supports_host(&Version::parse("4.0.5-rc.2").unwrap()));
        assert!(p.supports_host(&Version::parse("4.0.6").unwrap()));
    }
    #[test]
    fn invalid_identity_schema_and_future_schemes_fail_closed() {
        for (k, v) in [
            ("format_version", json!(2)),
            ("version", json!("1.*")),
            ("version", json!("01.0.0")),
            ("author", json!("ok\u{202e}")),
            ("id", json!("single")),
            ("id", json!("Org.example")),
            ("id", json!("org.-paint")),
            ("id", json!("org.audit/paint")),
            ("trusted", json!(true)),
            ("permissions", json!(["process.exec"])),
            ("permissions", json!(["background_tick", "background_tick"])),
        ] {
            let mut m = base();
            m[k] = v;
            assert!(parse(&m).is_err(), "{k}");
        }
        let mut m = base();
        m.as_object_mut().unwrap().remove("min_fns_version");
        assert!(parse(&m).is_err());
    }
    #[test]
    fn rejects_duplicates_before_serde_can_collapse_them() {
        let m = base().to_string();
        let duplicate = m.replacen('{', r#"{"id":"org.invalid.dupe","#, 1);
        assert!(PluginManifest::parse(duplicate.as_bytes()).is_err());
        let dup_payload = m.replace(
            r#""module.wasm":"#,
            &format!(r#""module.wasm":"{}","module.wasm":"#, "0".repeat(64)),
        );
        assert!(PluginManifest::parse(dup_payload.as_bytes()).is_err());
    }
    #[test]
    fn canonical_paths_digests_and_manifest_bounds() {
        for path in [
            "module.wasm",
            "ui/index.html",
            "ui/widgets/fill_2.js",
            "ui/themes/strong-1.css",
        ] {
            validate_payload_path(path).unwrap();
        }
        for path in [
            "manifest.json",
            "signature.sig",
            "MODULE.WASM",
            "ui/../x.js",
            "ui/a//x.js",
            "ui/.hidden/x.css",
            "ui/aux.html",
            "ui/LPT1.js",
            "ui/lpt1.js",
            "ui/a.js/b.js",
            "ui/a\\b.js",
            "ui/x.svg",
            "ui/styles.CSS",
            "ui/%2e%2e.js",
            "ui/x.html.",
        ] {
            assert!(validate_payload_path(path).is_err(), "{path}");
        }
        let mut m = base();
        m["files"]["module.wasm"] = json!("F".repeat(64));
        assert!(parse(&m).is_err());
        let mut m = base();
        m["files"].as_object_mut().unwrap().remove("ui/index.html");
        assert!(parse(&m).is_err());
        assert!(PluginManifest::parse(&vec![b' '; MAX_MANIFEST_BYTES + 1]).is_err());
    }
    #[test]
    fn network_permission_requires_exact_public_dns_scopes() {
        for s in [
            "localhost",
            "machine.local",
            "192.0.2.1",
            "0x7f.0x1",
            "[::1]",
            "*.public.org",
            "PUBLIC.org",
            "example.org.",
            "https://example.org",
            "example.org/path",
            "example.org:443",
            "https://user@example.org",
            "printer.home.arpa",
            "a..org",
            "foo.invalid",
            "sub.example.org\n",
            "únicode.org",
        ] {
            let mut m = base();
            m["permissions"] = json!(["network"]);
            m["allowed_domains"] = json!([s]);
            assert!(parse(&m).is_err(), "{s}");
        }
        let mut m = base();
        m["permissions"] = json!(["network"]);
        assert!(parse(&m).is_err());
        m["allowed_domains"] = json!(["example.org", "example.org"]);
        assert!(parse(&m).is_err());
        m["permissions"] = json!([]);
        m["allowed_domains"] = json!(["example.org"]);
        assert!(parse(&m).is_err());
    }
    #[test]
    fn capability_requests_are_not_grants_and_network_approvals_do_not_expand() {
        let mut m = base();
        m["permissions"] = json!(["background_tick", "network"]);
        m["allowed_domains"] = json!(["assets.example.org", "api.example.org"]);
        let p = parse(&m).unwrap();
        assert!(!PermissionGrants::default().allows(Permission::BackgroundTick));
        assert!(PermissionGrants::approved_subset(&p, [Permission::AssetsReadOwn]).is_err());
        assert!(PermissionGrants::approved_subset(&p, [Permission::Network]).is_err());
        assert!(
            PermissionGrants::approved_with_domains(
                &p,
                [Permission::Network],
                ["other.example.org"]
            )
            .is_err()
        );
        let g = PermissionGrants::approved_with_domains(
            &p,
            [Permission::Network],
            ["assets.example.org"],
        )
        .unwrap();
        assert!(g.allows_network_host("assets.example.org"));
        for name in [
            "api.example.org",
            "child.assets.example.org",
            "ASSETS.example.org",
            "assets.example.org.",
        ] {
            assert!(!g.allows_network_host(name));
        }
        assert!(!g.allows(Permission::BackgroundTick));
        let g = PermissionGrants::approved_subset(&p, [Permission::BackgroundTick]).unwrap();
        assert!(g.allows(Permission::BackgroundTick));
        assert!(!g.allows_network_host("assets.example.org"));
    }
}
