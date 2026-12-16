//! A compact brush tip, not an image/container or a reference to a file.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::Value;

const SIDE: usize = 48;
const MAX_ALPHA: usize = SIDE * SIDE;

fn dimension(value: &Value) -> Option<usize> {
    value
        .as_f64()
        .filter(|&n| n.fract() == 0.0 && (1.0..=SIDE as f64).contains(&n))
        .map(|n| n as usize)
}

pub(super) fn spacing(value: &Value) -> bool {
    value
        .as_f64()
        .is_some_and(|n| n.fract() == 0.0 && (5.0..=200.0).contains(&n))
}

pub(super) fn valid(value: &Value) -> bool {
    let Some(fields) = value.as_object().filter(|fields| fields.len() == 3) else {
        return false;
    };
    let (Some(w), Some(h), Some(alpha)) = (
        fields.get("w").and_then(dimension),
        fields.get("h").and_then(dimension),
        fields.get("a").and_then(Value::as_str),
    ) else {
        return false;
    };
    let pixels = w * h;
    if alpha.len() != pixels.div_ceil(3) * 4 {
        return false;
    }
    // STANDARD checks alphabet, exact padding, and canonical unused bits.
    let mut decoded = [0; MAX_ALPHA];
    STANDARD
        .decode_slice(alpha, &mut decoded)
        .is_ok_and(|n| n == pixels && decoded[..n].iter().any(|&a| a != 0))
}
