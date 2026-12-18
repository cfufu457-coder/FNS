//! Locally chosen attachments. The workspace holds only a content-addressed
//! reference, never a path or video bytes. Only the trusted workspace origins
//! serve these files; the embedded browser is a separate surface.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

const FILE_LIMIT: u64 = 32 * 1024 * 1024;
const STORE_LIMIT: u64 = 256 * 1024 * 1024;
const FOLDER: &str = "note-media";

#[derive(Clone)]
pub(crate) struct MediaStore(PathBuf);

#[derive(Serialize)]
pub(crate) struct VideoRef {
    id: String,
    mime: &'static str,
    name: String,
    size: u64,
}

#[derive(Clone, Copy)]
enum Kind {
    Mp4,
    Webm,
}

impl Kind {
    const ALL: [Self; 2] = [Self::Mp4, Self::Webm];

    fn file_name(self, id: &str) -> String {
        let ext = match self {
            Self::Mp4 => "mp4",
            Self::Webm => "webm",
        };
        format!("{id}.{ext}")
    }

    fn mime(self) -> &'static str {
        match self {
            Self::Mp4 => "video/mp4",
            Self::Webm => "video/webm",
        }
    }
}

fn sniff(data: &[u8]) -> Option<Kind> {
    let head = data.get(..12)?;
    if &head[4..8] == b"ftyp" {
        let end = u32::from_be_bytes(head[..4].try_into().ok()?) as usize;
        if !(16..=4096).contains(&end) || !(end - 16).is_multiple_of(4) {
            return None;
        }
        let ftyp = data.get(..end)?;
        return std::iter::once(&ftyp[8..12])
            .chain(ftyp[16..].chunks_exact(4))
            .any(|b| matches!(b, b"isom" | b"mp41" | b"mp42" | b"avc1" | b"M4V " | b"dash")
                || (b.starts_with(b"iso") && (b'2'..=b'9').contains(&b[3])))
            .then_some(Kind::Mp4);
    }
    let header = data.strip_prefix(&[0x1A, 0x45, 0xDF, 0xA3])?;
    let (size, width) = ebml_size(header)?;
    let mut fields = header.get(width..width.checked_add(size)?)?;
    if fields.len() > 4096 {
        return None;
    }
    while let Some(&first) = fields.first() {
        let id_len = first.leading_zeros() as usize + 1;
        if id_len > 4 {
            return None;
        }
        let id = fields.get(..id_len)?;
        let tail = fields.get(id_len..)?;
        let (size, size_len) = ebml_size(tail)?;
        let end = size_len.checked_add(size)?;
        if id == [0x42, 0x82] {
            return (tail.get(size_len..end)? == b"webm").then_some(Kind::Webm);
        }
        fields = tail.get(end..)?;
    }
    None
}

fn ebml_size(bytes: &[u8]) -> Option<(usize, usize)> {
    let first = *bytes.first()?;
    let zeros = first.leading_zeros() as usize;
    let width = zeros + 1;
    if width > 8 {
        return None;
    }
    let mut size = (first & (0x7f >> zeros)) as u64;
    for &byte in bytes.get(1..width)? {
        size = (size << 8) | u64::from(byte);
    }
    // Unknown-size VINT is not valid for the metadata read here.
    (size != (1_u64 << (7 * width)) - 1).then(|| usize::try_from(size).ok())
        .flatten().map(|size| (size, width))
}

fn regular_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return false;
            }
        }
        meta.is_file()
    })
}

fn media_directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return false;
            }
        }
        meta.is_dir()
    })
}

fn display_name(path: &Path) -> String {
    let src = path.file_name().unwrap_or_default().to_string_lossy();
    let mut name = String::new();
    for c in src.chars().filter(|c| {
        !c.is_control() && !matches!(*c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    }) {
        if name.len() + c.len_utf8() > 160 {
            break;
        }
        name.push(c);
    }
    let name = name.trim();
    if name.is_empty() { "Видео".into() } else { name.into() }
}

fn valid_id(id: &str) -> bool {
    id.strip_prefix("video_").is_some_and(|hash| {
        hash.len() == 64 && hash.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    })
}

impl MediaStore {
    pub(crate) fn new(profile: &Path) -> Self {
        Self(profile.join(FOLDER))
    }

    // Called only on the writer thread while it owns the workspace lock.
    pub(crate) fn import(&self, source: &Path) -> Result<VideoRef, String> {
        if !regular_file(source) {
            return Err("Выбери обычный локальный видеофайл.".into());
        }
        let file = File::open(source).map_err(|_| "Не удалось открыть выбранное видео.")?;
        let metadata = file.metadata().map_err(|_| "Не удалось прочитать размер видео.")?;
        if !metadata.is_file() || metadata.len() > FILE_LIMIT {
            return Err("Максимальный размер видео: 32 МиБ.".into());
        }
        let mut bytes = Vec::new();
        file.take(FILE_LIMIT + 1).read_to_end(&mut bytes).map_err(|_| "Не удалось прочитать видео.")?;
        let size = bytes.len() as u64;
        if size > FILE_LIMIT {
            return Err("Максимальный размер видео: 32 МиБ.".into());
        }
        let kind = sniff(&bytes).ok_or("Поддерживаются только видео MP4 и WebM.")?;
        let id = format!("video_{:x}", Sha256::digest(&bytes));

        match fs::symlink_metadata(&self.0) {
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let builder = fs::DirBuilder::new();
                #[cfg(unix)]
                let builder = {
                    use std::os::unix::fs::DirBuilderExt;
                    let mut builder = builder;
                    builder.mode(0o700);
                    builder
                };
                builder.create(&self.0).map_err(|_| "Не удалось создать хранилище видео FNS.")?;
            }
            Err(_) => return Err("Хранилище видео FNS недоступно.".into()),
        }
        if !media_directory(&self.0) {
            return Err("Хранилище видео FNS недоступно.".into());
        }
        let dest = self.0.join(kind.file_name(&id));
        if regular_file(&dest) {
            let mut reader = File::open(&dest).map_err(|_| "Не удалось проверить сохранённое видео.")?;
            let mut probe = [0; 8192];
            for block in bytes.chunks(probe.len()) {
                reader.read_exact(&mut probe[..block.len()]).map_err(|_| "Повреждён файл видео FNS.")?;
                if block != &probe[..block.len()] {
                    return Err("Повреждён файл видео FNS.".into());
                }
            }
            if reader.read(&mut probe[..1]).map_err(|_| "Повреждён файл видео FNS.")? != 0 {
                return Err("Повреждён файл видео FNS.".into());
            }
        } else {
            let mut usage = 0u64;
            let entries = fs::read_dir(&self.0).map_err(|_| "Хранилище видео FNS недоступно.")?;
            for entry in entries {
                let entry = entry.map_err(|_| "Хранилище видео FNS недоступно.")?;
                // Include interrupted writes in the cap, not just live IDs.
                let meta = fs::symlink_metadata(entry.path()).map_err(|_| "Хранилище видео FNS недоступно.")?;
                if meta.is_file() {
                    usage = usage.saturating_add(meta.len());
                }
                if usage.saturating_add(size) > STORE_LIMIT {
                    return Err("Хранилище видео FNS заполнено (256 МиБ).".into());
                }
            }
            crate::storage::write_atomic(&dest, &bytes)?;
        }
        Ok(VideoRef { id, mime: kind.mime(), name: display_name(source), size })
    }

    pub(crate) fn open(&self, relative_url: &str) -> Option<Media> {
        let id = relative_url.strip_prefix("note-media/").filter(|id| valid_id(id))?;
        if !media_directory(&self.0) {
            return None;
        }
        for kind in Kind::ALL {
            let path = self.0.join(kind.file_name(id));
            if !regular_file(&path) {
                continue;
            }
            let file = File::open(path).ok()?;
            let meta = file.metadata().ok()?;
            let len = meta.len();
            if meta.is_file() && (1..=FILE_LIMIT).contains(&len) {
                return Some(Media { file, len, mime: kind.mime() });
            }
        }
        None
    }
}

pub(crate) struct Media {
    file: File,
    pub(crate) len: u64,
    pub(crate) mime: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ByteSpan {
    pub(crate) from: u64,
    pub(crate) to: u64,
    pub(crate) partial: bool,
}

impl ByteSpan {
    pub(crate) fn parse(header: Option<&str>, len: u64) -> Option<Self> {
        let last = len.checked_sub(1)?;
        let Some(header) = header else {
            return Some(Self { from: 0, to: last, partial: false });
        };
        let (left, right) = header.strip_prefix("bytes=")?.split_once('-')?;
        let integer = |s: &str| s.bytes().all(|c| c.is_ascii_digit()).then(|| s.parse::<u64>().ok()).flatten();
        let (from, to) = if left.is_empty() {
            let suffix = integer(right)?;
            if suffix == 0 { return None; }
            (len.saturating_sub(suffix), last)
        } else {
            let from = integer(left)?;
            let to = if right.is_empty() { last } else { integer(right)?.min(last) };
            (from, to)
        };
        (from <= to).then_some(Self { from, to, partial: true })
    }

    pub(crate) fn content_range(self, len: u64) -> String {
        format!("bytes {}-{}/{len}", self.from, self.to)
    }
}

impl Media {
    pub(crate) fn read(self, span: ByteSpan) -> Option<Vec<u8>> {
        let Self { mut file, len, .. } = self;
        if span.from > span.to || span.to >= len {
            return None;
        }
        file.seek(SeekFrom::Start(span.from)).ok()?;
        let mut result = vec![0; usize::try_from(span.to - span.from + 1).ok()?];
        file.read_exact(&mut result).ok()?;
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_ranges_are_bounded_and_do_not_accept_multiple_ranges() {
        let span = |from, to, partial| Some(ByteSpan { from, to, partial });
        assert_eq!(ByteSpan::parse(None, 10), span(0, 9, false));
        assert_eq!(ByteSpan::parse(Some("bytes=2-500"), 10), span(2, 9, true));
        assert_eq!(ByteSpan::parse(Some("bytes=2-"), 10), span(2, 9, true));
        assert_eq!(ByteSpan::parse(Some("bytes=-2"), 10), span(8, 9, true));
        for header in ["bytes=10-", "bytes=-0", "bytes=3-2", "bytes=0-1,4-5", "bytes=+1-", "bytes=0- 1"] {
            assert_eq!(ByteSpan::parse(Some(header), 10), None);
        }
    }

    #[test]
    fn attachment_survives_reopen_without_original_and_has_no_path_surface() {
        let root = std::env::temp_dir().join(format!(
            "fns-media-{}-{}", std::process::id(),
            std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        let source = root.join("Клип.mp4");
        let mp4_stub = b"\x00\x00\x00\x14ftypisom\x00\x00\x02\x00mp41";
        fs::write(&source, mp4_stub).unwrap();
        let first = MediaStore::new(&root).import(&source).unwrap();
        assert_eq!(first.name, "Клип.mp4");
        assert_eq!(MediaStore::new(&root).import(&source).unwrap().id, first.id);
        fs::remove_file(source).unwrap();
        let reopened = MediaStore::new(&root);
        let file = reopened.open(&format!("note-media/{}", first.id)).unwrap();
        let span = ByteSpan::parse(Some("bytes=4-7"), file.len).unwrap();
        assert_eq!(file.mime, "video/mp4");
        assert_eq!(file.read(span).unwrap(), b"ftyp");
        assert!(reopened.open("note-media/../../workspace.json").is_none());
        assert!(reopened.open(&format!("note-media/{}?download=1", first.id)).is_none());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sniff_rejects_nonvideo_and_detects_webm_doctype() {
        assert!(sniff(b"<html>not a video</html>").is_none());
        let ebml = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm\x00";
        assert_eq!(sniff(ebml).unwrap().mime(), "video/webm");
        assert!(sniff(b"\x1a\x45\xdf\xa3\x8b\x42\x82\x88matroska").is_none());
    }
}
