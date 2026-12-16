//! Offline document exporters. No rendering of active HTML, external links,
//! file paths, processes, or remote resources.
use base64::{Engine, engine::general_purpose};
use image::{
    ImageEncoder, ImageFormat, ImageReader, codecs::jpeg::JpegEncoder, imageops::FilterType,
};
use scraper::{Html, Node};
use serde::Deserialize;
use std::{
    fmt::Write as FmtWrite,
    io::{Cursor, Write},
};

#[path = "exports/docx.rs"]
mod docx;
#[path = "exports/pdf.rs"]
mod pdf;
#[path = "exports/pptx.rs"]
mod pptx;
#[path = "slide_image.rs"]
mod slide_image;

const FONT: &[u8] = include_bytes!("../assets/doc-export/DejaVuSans.ttf");
const MAX_NOTES: usize = 1000;
const MAX_INPUT: usize = 32 * 1024 * 1024;
const MAX_TEXT: usize = 512 * 1024;
const MAX_IMAGES: usize = 100;
const MAX_OUTPUT: usize = 48 * 1024 * 1024;
const TOO_LARGE: &str = "Документ слишком большой. Экспортируй заметки по отдельности.";
const INVALID: &str = "Некорректное содержимое документа.";

pub struct FormatInfo {
    pub extension: &'static str,
    pub mime: &'static str,
}

pub fn format_info(format: &str) -> Option<FormatInfo> {
    let (extension, mime) = match format {
        "pdf" => ("pdf", "application/pdf"),
        "docx" => (
            "docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        "pptx" => (
            "pptx",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ),
        "txt" => ("txt", "text/plain"),
        "md" => ("md", "text/markdown"),
        _ => return None,
    };
    Some(FormatInfo { extension, mime })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input<'a> {
    #[serde(borrow)]
    title: std::borrow::Cow<'a, str>,
    #[serde(borrow)]
    notes: Vec<InNote<'a>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InNote<'a> {
    #[serde(default, borrow)]
    title: std::borrow::Cow<'a, str>,
    #[serde(borrow)]
    html: std::borrow::Cow<'a, str>,
    #[serde(default)]
    presentation: bool,
    #[serde(default)]
    layout: Option<SlideLayout>,
    #[serde(default, borrow)]
    background: Option<std::borrow::Cow<'a, str>>,
    #[serde(default, borrow)]
    image: Option<std::borrow::Cow<'a, str>>,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum SlideLayout {
    #[default]
    Text,
    Title,
    ImageLeft,
    ImageRight,
}

impl SlideLayout {
    fn shows_image(self) -> bool {
        matches!(self, Self::ImageLeft | Self::ImageRight)
    }
}

struct SlideSpec {
    layout: SlideLayout,
    background: Option<[u8; 3]>,
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
struct Style(u8);

impl Style {
    const BOLD: u8 = 1;
    const ITALIC: u8 = 2;
    const UNDERLINE: u8 = 4;
    const STRIKE: u8 = 8;
    fn has(self, flag: u8) -> bool {
        self.0 & flag != 0
    }
}

#[derive(Default, Clone)]
struct Run {
    text: String,
    style: Style,
}

#[derive(Default)]
struct Para {
    runs: Vec<Run>,
    heading: bool,
}

impl Para {
    fn plain(&self) -> String {
        self.runs.iter().map(|r| r.text.as_str()).collect()
    }
    fn empty(&self) -> bool {
        self.runs.iter().all(|r| r.text.trim().is_empty())
    }
    fn push(&mut self, text: &str, style: Style, keep_spaces: bool) {
        let mut trimmed = String::new();
        let mut last_whitespace = self
            .runs
            .last()
            .is_none_or(|r| r.text.ends_with(' ') || r.text.ends_with('\n'));
        if keep_spaces {
            trimmed.extend(text.replace("\r\n", "\n").chars().filter(|&c| xml_char(c)));
        } else {
            for c in text.chars().filter(|&c| xml_char(c)) {
                if c.is_whitespace() {
                    if !last_whitespace {
                        trimmed.push(' ');
                    }
                    last_whitespace = true;
                } else {
                    trimmed.push(c);
                    last_whitespace = false;
                }
            }
        }
        if trimmed.is_empty() {
            return;
        }
        if let Some(last) = self.runs.last_mut().filter(|r| r.style == style) {
            last.text.push_str(&trimmed);
        } else {
            self.runs.push(Run {
                text: trimmed,
                style,
            });
        }
    }
}

struct Pic {
    w: u32,
    h: u32,
    jpeg: Vec<u8>,
    alt: String,
}

enum Block {
    Text(Para),
    Image(Pic),
}

struct Note {
    title: String,
    blocks: Vec<Block>,
    slide: Option<SlideSpec>,
}

struct Document {
    title: String,
    notes: Vec<Note>,
}

fn xml_char(c: char) -> bool {
    !matches!(c, '\u{0}'..='\u{8}' | '\u{B}' | '\u{C}' | '\u{E}'..='\u{1F}' | '\u{FFFE}' | '\u{FFFF}')
}

fn xml(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars().filter(|&c| xml_char(c)) {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(c),
        }
    }
    out
}

fn label(s: &str, fallback: &str) -> String {
    let result: String = s
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|&c| xml_char(c))
        .take(250)
        .collect();
    if result.is_empty() {
        fallback.to_string()
    } else {
        result
    }
}

fn photo(src: &str, alt: &str) -> Option<Pic> {
    let (mime, data) = src.strip_prefix("data:")?.split_once(";base64,")?;
    let format = match mime.to_ascii_lowercase().as_str() {
        "image/png" => ImageFormat::Png,
        "image/jpeg" | "image/jpg" => ImageFormat::Jpeg,
        "image/gif" => ImageFormat::Gif,
        "image/webp" => ImageFormat::WebP,
        _ => return None,
    };
    if data.len() > 12 * 1024 * 1024 {
        return None;
    }
    let bytes = general_purpose::STANDARD.decode(data).ok()?;
    let mut reader = ImageReader::with_format(Cursor::new(&bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let im = reader.decode().ok()?;
    let rgba = if im.width() > 1600 || im.height() > 1600 {
        im.resize(1600, 1600, FilterType::Triangle).into_rgba8()
    } else {
        im.into_rgba8()
    };
    let (w, h) = rgba.dimensions();
    let mut rgb = Vec::with_capacity(w as usize * h as usize * 3);
    for p in rgba.pixels() {
        let a = u32::from(p[3]);
        rgb.extend(
            p.0[..3]
                .iter()
                .map(|&c| ((u32::from(c) * a + 255 * (255 - a) + 127) / 255) as u8),
        );
    }
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 88)
        .write_image(&rgb, w, h, image::ExtendedColorType::Rgb8)
        .ok()?;
    Some(Pic {
        w,
        h,
        jpeg,
        alt: label(alt, ""),
    })
}

#[derive(Default)]
struct Parser {
    para: Para,
    blocks: Vec<Block>,
    // Limits across the entire document, carried forward into each note.
    images: usize,
    image_bytes: usize,
    text_bytes: usize,
    list: Vec<(bool, u32)>,
}

impl Parser {
    fn flush(&mut self) -> Result<(), String> {
        let p = std::mem::take(&mut self.para);
        if !p.empty() {
            self.text_bytes += p.runs.iter().map(|r| r.text.len()).sum::<usize>();
            if self.text_bytes > MAX_TEXT {
                return Err(TOO_LARGE.into());
            }
            self.blocks.push(Block::Text(p));
        }
        Ok(())
    }
    fn mark(&mut self, text: &str, style: Style, pre: bool) {
        self.para.push(text, style, pre);
    }

    fn add_picture(&mut self, picture: Pic) -> Result<(), String> {
        self.images += 1;
        self.image_bytes += picture.jpeg.len();
        if self.images > MAX_IMAGES || self.image_bytes > MAX_OUTPUT / 2 {
            return Err(TOO_LARGE.into());
        }
        self.blocks.push(Block::Image(picture));
        Ok(())
    }
}

fn slide_background(value: &str) -> Option<[u8; 3]> {
    let hex = value.strip_prefix('#')?;
    if hex.len() != 6 || !hex.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    let number = u32::from_str_radix(hex, 16).ok()?;
    Some([(number >> 16) as u8, (number >> 8) as u8, number as u8])
}

fn parse(input: Input<'_>, images: bool) -> Result<Document, String> {
    if input.notes.len() > MAX_NOTES
        || input
            .notes
            .iter()
            .map(|n| {
                n.title.len()
                    + n.html.len()
                    + n.image.as_ref().map_or(0, |p| p.len())
                    + n.background.as_ref().map_or(0, |p| p.len())
            })
            .sum::<usize>()
            + input.title.len()
            > MAX_INPUT
    {
        return Err(TOO_LARGE.into());
    }
    let title = label(&input.title, "FNS");
    let mut parser = Parser::default();
    let mut notes = Vec::with_capacity(input.notes.len());
    for note in input.notes {
        let slide = if note.presentation {
            let background = match note.background.as_deref() {
                Some(color) => Some(slide_background(color).ok_or(INVALID)?),
                None => None,
            };
            Some(SlideSpec {
                layout: note.layout.unwrap_or(if note.image.is_some() {
                    SlideLayout::ImageRight
                } else {
                    SlideLayout::Text
                }),
                background,
            })
        } else {
            if note.layout.is_some() || note.background.is_some() || note.image.is_some() {
                return Err(INVALID.into());
            }
            None
        };
        let image_size = note
            .image
            .as_deref()
            .map(|uri| slide_image::jpeg_dimensions(uri).ok_or(INVALID))
            .transpose()?;
        let html = Html::parse_fragment(&note.html);
        enum Visit<T> {
            Open(T, Style, bool, usize),
            Close(bool, bool, bool),
        }
        let mut stack: Vec<_> = html
            .root_element()
            .children()
            .rev()
            .map(|n| Visit::Open(n, Style::default(), false, 0))
            .collect();
        while let Some(visit) = stack.pop() {
            let (node, mut style, mut pre, depth) = match visit {
                Visit::Open(node, style, pre, depth) => (node, style, pre, depth),
                Visit::Close(block, list, cell) => {
                    if block {
                        parser.flush()?;
                    }
                    if list {
                        parser.list.pop();
                    }
                    if cell {
                        parser.mark("  ", Style::default(), true);
                    }
                    continue;
                }
            };
            if depth > 80 {
                return Err(INVALID.into());
            }
            match node.value() {
                Node::Text(text) => parser.mark(&text.text, style, pre),
                Node::Element(el) => {
                    let tag = el.name();
                    if tag == "button"
                        || el.attr("class").is_some_and(|css| {
                            css.split_ascii_whitespace()
                                .any(|c| matches!(c, "img-bar" | "img-drag"))
                        })
                    {
                        continue;
                    }

                    if matches!(
                        tag,
                        "script"
                            | "style"
                            | "template"
                            | "iframe"
                            | "object"
                            | "svg"
                            | "math"
                            | "noscript"
                            | "audio"
                            | "video"
                    ) {
                        continue;
                    }
                    if tag == "img" {
                        if note.presentation {
                            // The pane uses its single typed `image` field;
                            // ignore any compatibility HTML duplicate.
                            continue;
                        }
                        parser.flush()?;
                        let alt = el.attr("alt").map(|v| label(v, "")).unwrap_or_default();
                        let src = el.attr("src").unwrap_or_default();
                        if images && src.starts_with("data:image/") && parser.images >= MAX_IMAGES {
                            return Err(TOO_LARGE.into());
                        }
                        if let Some(pic) = images.then(|| photo(src, &alt)).flatten() {
                            parser.add_picture(pic)?;
                        } else {
                            parser.mark(
                                if alt.is_empty() {
                                    "[🖼]"
                                } else {
                                    alt.as_str()
                                },
                                style,
                                false,
                            );
                            parser.flush()?;
                        }
                        continue;
                    }
                    if tag == "br" {
                        parser.mark("\n", style, true);
                        continue;
                    }
                    if tag == "hr" {
                        parser.flush()?;
                        parser.mark("────────", style, false);
                        parser.flush()?;
                        continue;
                    }
                    let list = matches!(tag, "ul" | "ol");
                    let heading = matches!(tag, "h1" | "h2" | "h3" | "h4" | "h5" | "h6");
                    let block = heading
                        || list
                        || matches!(
                            tag,
                            "p" | "div"
                                | "section"
                                | "article"
                                | "blockquote"
                                | "pre"
                                | "li"
                                | "figcaption"
                                | "figure"
                                | "tr"
                        );
                    if block {
                        parser.flush()?;
                    }
                    match tag {
                        "ul" | "ol" => parser.list.push((tag == "ol", 0)),
                        "li" => {
                            let leader = match parser.list.last_mut() {
                                Some((true, i)) => {
                                    *i += 1;
                                    format!("{i}. ")
                                }
                                _ => "• ".into(),
                            };
                            parser.mark(&leader, style, true);
                        }
                        "b" | "strong" => style.0 |= Style::BOLD,
                        "i" | "em" | "blockquote" => style.0 |= Style::ITALIC,
                        "u" => style.0 |= Style::UNDERLINE,
                        "strike" | "s" | "del" => style.0 |= Style::STRIKE,
                        "pre" => pre = true,
                        _ => {}
                    }
                    if let Some(css) = el.attr("style").filter(|s| s.len() <= 2048) {
                        for decl in css.split(';') {
                            if let Some((name, value)) = decl.split_once(':') {
                                style.0 |= match (name.trim(), value.trim()) {
                                    ("font-weight", "bold" | "700" | "800" | "900") => Style::BOLD,
                                    ("font-style", "italic" | "oblique") => Style::ITALIC,
                                    ("text-decoration", "underline") => Style::UNDERLINE,
                                    ("text-decoration", "line-through") => Style::STRIKE,
                                    _ => 0,
                                };
                            }
                        }
                    }
                    if heading {
                        parser.para.heading = true;
                        style.0 |= Style::BOLD;
                    }
                    stack.push(Visit::Close(block, list, matches!(tag, "th" | "td")));
                    stack.extend(
                        node.children()
                            .rev()
                            .map(|n| Visit::Open(n, style, pre, depth + 1)),
                    );
                }
                _ => {}
            }
        }
        parser.flush()?;
        if images
            && slide.as_ref().is_some_and(|s| s.layout.shows_image())
            && let Some(src) = note.image.as_deref()
        {
            if parser.images >= MAX_IMAGES {
                return Err(TOO_LARGE.into());
            }
            let picture = photo(src, "").ok_or(INVALID)?;
            if image_size != Some((picture.w, picture.h)) {
                return Err(INVALID.into());
            }
            parser.add_picture(picture)?;
        }
        notes.push(Note {
            title: label(&note.title, ""),
            blocks: std::mem::take(&mut parser.blocks),
            slide,
        });
        parser.list.clear();
    }
    Ok(Document { title, notes })
}

#[allow(dead_code)]
pub fn render(format: &str, data: &serde_json::Value) -> Result<Vec<u8>, String> {
    let spec = format_info(format).ok_or("Неизвестный формат экспорта.")?;
    let _ = (spec.extension, spec.mime);
    let body = Input::deserialize(data).map_err(|_| INVALID.to_owned())?;
    let document = parse(body, matches!(format, "pdf" | "docx" | "pptx"))?;
    let bytes = match format {
        "pdf" => pdf::build(&document),
        "docx" => docx::build(&document),
        "pptx" => pptx::build(&document),
        "txt" => Ok(text(&document, false).into_bytes()),
        "md" => Ok(text(&document, true).into_bytes()),
        _ => unreachable!(),
    }?;
    if bytes.len() > MAX_OUTPUT {
        return Err(TOO_LARGE.into());
    }
    Ok(bytes)
}

fn markdown(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '&' | '<' | '>') {
            out.push_str(match c {
                '&' => "&amp;",
                '<' => "&lt;",
                _ => "&gt;",
            });
        } else {
            if matches!(
                c,
                '\\' | '*' | '_' | '[' | ']' | '#' | '!' | '~' | '|' | '`'
            ) {
                out.push('\\');
            }
            out.push(c);
        }
    }
    out
}

fn text(doc: &Document, md: bool) -> String {
    let mut s = if md {
        format!("# {}\n", markdown(&doc.title))
    } else {
        format!("{}\n", doc.title)
    };
    for n in &doc.notes {
        if !n.title.is_empty() && n.title != doc.title {
            if md {
                let _ = writeln!(s, "\n## {}", markdown(&n.title));
            } else {
                let _ = writeln!(s, "\n{}", n.title);
            }
        }
        for b in &n.blocks {
            match b {
                Block::Text(p) => {
                    s.push('\n');
                    if md && p.heading {
                        s.push_str("### ");
                    }
                    for r in &p.runs {
                        if md {
                            let open = if r.style.has(Style::BOLD) && r.style.has(Style::ITALIC) {
                                "***"
                            } else if r.style.has(Style::BOLD) && !p.heading {
                                "**"
                            } else if r.style.has(Style::ITALIC) {
                                "*"
                            } else {
                                ""
                            };
                            s.push_str(open);
                            s.push_str(&markdown(&r.text));
                            s.push_str(open);
                        } else {
                            s.push_str(&r.text);
                        }
                    }
                    s.push('\n');
                }
                Block::Image(_) => unreachable!(),
            }
        }
    }
    s
}

fn face() -> Result<ttf_parser::Face<'static>, String> {
    ttf_parser::Face::parse(FONT, 0).map_err(|_| "Не удалось загрузить шрифт экспорта.".to_owned())
}

fn wrap(s: &str, maximum: f32, pt: f32, face: &ttf_parser::Face<'_>) -> Vec<String> {
    let scale = pt / f32::from(face.units_per_em());
    let width = |c: char| {
        face.glyph_index(c)
            .and_then(|g| face.glyph_hor_advance(g))
            .map_or(pt * 0.62, |advance| f32::from(advance) * scale)
    };
    let mut lines = Vec::new();
    for para in s.split('\n') {
        let mut current = String::new();
        let mut total = 0.0;
        for word in para.split_whitespace() {
            let advance: f32 = word.chars().map(&width).sum();
            if !current.is_empty() {
                if total + width(' ') + advance > maximum {
                    lines.push(std::mem::take(&mut current));
                    total = 0.0;
                } else {
                    current.push(' ');
                    total += width(' ');
                }
            }
            for c in word.chars() {
                let w = width(c);
                if total + w > maximum && !current.is_empty() {
                    lines.push(std::mem::take(&mut current));
                    total = 0.0;
                }
                current.push(c);
                total += w;
            }
        }
        lines.push(current);
    }
    lines
}

struct Bundle(zip::ZipWriter<Cursor<Vec<u8>>>);
impl Bundle {
    fn new() -> Self {
        Self(zip::ZipWriter::new(Cursor::new(Vec::new())))
    }
    fn part(&mut self, name: &str, data: impl AsRef<[u8]>) -> Result<(), String> {
        let compression = if name.ends_with(".jpg") || name.ends_with(".jpeg") {
            zip::CompressionMethod::Stored
        } else {
            zip::CompressionMethod::Deflated
        };
        self.0
            .start_file(
                name,
                zip::write::SimpleFileOptions::default().compression_method(compression),
            )
            .map_err(|e| e.to_string())?;
        self.0.write_all(data.as_ref()).map_err(|e| e.to_string())
    }
    fn finish(self) -> Result<Vec<u8>, String> {
        self.0
            .finish()
            .map(|b| b.into_inner())
            .map_err(|e| e.to_string())
    }
}

const XML: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
const PKG: &str = "http://schemas.openxmlformats.org/package/2006";
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

fn rel(id: &str, kind: &str, path: &str) -> String {
    format!(r#"<Relationship Id="{id}" Type="{REL}/{kind}" Target="{path}"/>"#)
}
fn rels(children: &str) -> String {
    format!(r#"{XML}<Relationships xmlns="{PKG}/relationships">{children}</Relationships>"#)
}
fn root_rels(path: &str) -> String {
    rels(&rel("rId1", "officeDocument", path))
}
fn fit(w: u32, h: u32, max_w: f32, max_h: f32) -> (f32, f32) {
    let (w, h) = (w as f32, h as f32);
    let scale = (max_w / w).min(max_h / h).min(1.0);
    (w * scale, h * scale)
}
