//! Detached .fnsx publisher signatures. No keys are accepted on a plug-in's say-so.
//! Verifying a signature authenticates exact manifest bytes, not code safety or
//! capabilities. The package inspector must separately verify its file hashes.
use crate::manifest::MAX_MANIFEST_BYTES;
use ed25519_dalek::{Signature, VerifyingKey};

/// The final NUL byte is significant. This is ordinary RFC 8032 Ed25519 over
/// this application prefix plus the raw manifest, not Ed25519ph or Ed25519ctx.
pub const SIGNING_DOMAIN: &[u8] = b"FNSX-MANIFEST-V1\0";
/// Raw Ed25519 public key (32 bytes) followed by its raw signature (64 bytes).
pub const SIGNATURE_FILE_BYTES: usize = 96;

/// Inspection result only. Neither variant is an execution grant.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SignatureStatus {
    Unsigned,
    Verified { public_key: [u8; 32] },
}

/// `trusted_keys` is host policy, never a list from the package or UI. The host
/// must bind the returned fingerprint/key to the expected publisher for installs
/// and updates: it cannot infer package-ID ownership from arbitrary trusted keys.
/// Missing signatures are distinguishable from *present but invalid* signatures.
pub fn verify_signature(
    manifest_bytes: &[u8],
    signature_file: Option<&[u8]>,
    trusted_keys: &[[u8; 32]],
) -> Result<SignatureStatus, String> {
    if manifest_bytes.is_empty() || manifest_bytes.len() > MAX_MANIFEST_BYTES {
        return Err("Invalid manifest length for a package signature".into());
    }
    let Some(envelope) = signature_file else {
        return Ok(SignatureStatus::Unsigned);
    };
    if envelope.len() != SIGNATURE_FILE_BYTES {
        return Err("Invalid signature.sig length".into());
    }
    let (key_bytes, sig_bytes) = envelope.split_at(32);
    let public_key: [u8; 32] = key_bytes.try_into().map_err(|_| "Invalid signer key")?;
    if !trusted_keys.contains(&public_key) {
        return Err("Unrecognized package signer".into());
    }
    let key = VerifyingKey::from_bytes(&public_key).map_err(|_| "Invalid signer key")?;
    let signature = Signature::from_slice(sig_bytes).map_err(|_| "Invalid Ed25519 signature")?;
    let mut message = Vec::with_capacity(SIGNING_DOMAIN.len() + manifest_bytes.len());
    message.extend_from_slice(SIGNING_DOMAIN);
    message.extend_from_slice(manifest_bytes);
    key.verify_strict(&message, &signature)
        .map_err(|_| "Package manifest signature verification failed")?;
    Ok(SignatureStatus::Verified { public_key })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Interoperability vectors generated independently with Python cryptography
    // using the public test seed 00..1f, against the *literal* bytes below.
    const MANIFEST: &[u8] = br#"{"id":"demo"}"#;
    const PUBLIC_KEY_HEX: &str = "03a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8";
    const SIGNATURE_HEX: &str = "8b0143e436dbd2df42625f8124197efb5d5ebb5b0e50f10bbd396c67b70fa2e5c66a811ff1117efef2dcc0e0f2bb59a59d5918ed499a96db908d0be345a6d908";
    const RAW_MESSAGE_SIGNATURE_HEX: &str = "0155525401c35861e438175ea2220e769d602f5a12ab7a4e483437bae54beac0ba34beada017ed1caae1df699dd11c1e26144244e046cbab32faf8b8547f460d";

    fn decode(hex: &str) -> Vec<u8> {
        (0..hex.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
            .collect()
    }
    fn fixture(signature: &str) -> ([u8; 32], Vec<u8>) {
        let key: [u8; 32] = decode(PUBLIC_KEY_HEX).try_into().unwrap();
        (key, [key.as_slice(), decode(signature).as_slice()].concat())
    }

    #[test]
    fn verifies_interoperable_domain_prefixed_manifest() {
        let (key, envelope) = fixture(SIGNATURE_HEX);
        assert_eq!(
            verify_signature(MANIFEST, Some(&envelope), &[key]).unwrap(),
            SignatureStatus::Verified { public_key: key }
        );
    }
    #[test]
    fn unsigned_is_distinct_from_unknown_or_invalid_signature() {
        let (key, mut envelope) = fixture(SIGNATURE_HEX);
        assert_eq!(
            verify_signature(MANIFEST, None, &[]).unwrap(),
            SignatureStatus::Unsigned
        );
        assert!(verify_signature(MANIFEST, Some(&envelope), &[]).is_err());
        assert!(verify_signature(MANIFEST, Some(&[]), &[key]).is_err());
        assert!(verify_signature(MANIFEST, Some(&envelope[1..]), &[key]).is_err());
        envelope[44] ^= 1;
        assert!(verify_signature(MANIFEST, Some(&envelope), &[key]).is_err());
    }
    #[test]
    fn rejects_other_domains_and_json_reformatting() {
        let (key, plain) = fixture(RAW_MESSAGE_SIGNATURE_HEX);
        assert!(verify_signature(MANIFEST, Some(&plain), &[key]).is_err());
        let (_, valid) = fixture(SIGNATURE_HEX);
        assert!(verify_signature(br#"{ "id": "demo" }"#, Some(&valid), &[key]).is_err());
    }
    #[test]
    fn bounds_the_signed_message_before_allocation() {
        let (key, envelope) = fixture(SIGNATURE_HEX);
        assert!(verify_signature(&[], None, &[]).is_err());
        assert!(
            verify_signature(&vec![0; MAX_MANIFEST_BYTES + 1], Some(&envelope), &[key]).is_err()
        );
    }
}
