use serde::Deserialize;
use std::{fs::File, io::Read, path::Path};

const LIMIT: usize = crate::storage::migration::canvas_data::ARCHIVE_MAX;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Operation {
    Open,
    Save,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Request {
    pub board_id: String,
    pub id: String,
    pub operation: Operation,
    pub format: String,
}

impl Request {
    pub(crate) fn parse(text: &str) -> Result<Self, String> {
        if text.len() > 1024 {
            return Err("Слишком большой запрос проекта".into());
        }
        let r: Self = serde_json::from_str(text).map_err(|_| "Некорректный запрос проекта")?;
        let valid = |s: &str| {
            (1..=128).contains(&s.len())
                && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        };
        if !valid(&r.id) || !valid(&r.board_id) || r.format != "ora" {
            return Err("Некорректное окно или формат проекта".into());
        }
        Ok(r)
    }
}

pub(crate) fn valid_bytes(bytes: &[u8]) -> bool {
    bytes.len() <= LIMIT && bytes.starts_with(b"PK\x03\x04")
}

pub(crate) fn read(path: &Path) -> Result<Vec<u8>, String> {
    if !path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("ora")) {
        return Err("Выбери проект OpenRaster (.ora)".into());
    }
    if !path.metadata().is_ok_and(|m| m.is_file() && m.len() <= LIMIT as u64) {
        return Err("Проект недоступен или больше 16 МиБ".into());
    }
    let file = File::open(path).map_err(|_| "Не удалось открыть выбранный проект")?;
    let mut bytes = Vec::new();
    file.take(LIMIT as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Не удалось прочитать проект")?;
    if !valid_bytes(&bytes) {
        return Err("Проект повреждён или больше 16 МиБ".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bridge_rejects_paths_and_non_allowlisted_formats() {
        assert!(Request::parse(r#"{"boardId":"b","id":"m","operation":"open","format":"ora"}"#).is_ok());
        assert!(Request::parse(r#"{"boardId":"b","id":"m","operation":"open","format":"ora","path":"x.ora"}"#).is_err());
        assert!(Request::parse(r#"{"boardId":"b","id":"m","operation":"save","format":"exe"}"#).is_err());
        assert!(Request::parse(r#"{"boardId":"../b","id":"m","operation":"open","format":"ora"}"#).is_err());
    }
}
