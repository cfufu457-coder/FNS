use super::*;
use flate2::{Compression, write::ZlibEncoder};
use std::collections::BTreeMap;

const X: f32 = 53.0;
const TOP: f32 = 779.0;
const BOTTOM: f32 = 52.0;
const BODY: f32 = 488.0;
const MAX_PAGES: usize = 600;

type Objects = Vec<Vec<u8>>;

fn object(objects: &mut Objects, content: impl Into<Vec<u8>>) -> usize {
    objects.push(content.into());
    objects.len()
}

fn stream(
    objects: &mut Objects,
    content: &[u8],
    extra: &str,
    compress: bool,
) -> Result<usize, String> {
    let owned;
    let (content, filter) = if compress {
        let mut compressor = ZlibEncoder::new(Vec::new(), Compression::fast());
        compressor.write_all(content).map_err(|e| e.to_string())?;
        owned = compressor.finish().map_err(|e| e.to_string())?;
        (owned.as_slice(), "/Filter /FlateDecode")
    } else {
        (content, "")
    };
    let mut buffer =
        format!("<< /Length {} {filter} {extra} >>\nstream\n", content.len()).into_bytes();
    buffer.extend_from_slice(content);
    buffer.extend_from_slice(b"\nendstream");
    Ok(object(objects, buffer))
}

struct Font {
    face: ttf_parser::Face<'static>,
    // Each Unicode scalar gets its own CID, including unsupported glyphs.
    // PDF copy/search receives the original scalar from /ToUnicode.
    code: BTreeMap<char, u16>,
    chars: Vec<char>,
}
impl Font {
    fn new() -> Result<Self, String> {
        Ok(Self {
            face: face()?,
            code: BTreeMap::new(),
            chars: Vec::new(),
        })
    }
    fn hex(&mut self, line: &str) -> Result<String, String> {
        let mut s = String::new();
        for c in line.chars().filter(|&c| xml_char(c)) {
            let code = if let Some(code) = self.code.get(&c) {
                *code
            } else {
                let code = u16::try_from(self.chars.len() + 1).map_err(|_| TOO_LARGE.to_owned())?;
                self.chars.push(c);
                self.code.insert(c, code);
                code
            };
            let _ = write!(s, "{code:04X}");
        }
        Ok(s)
    }
    fn emit(&self, objects: &mut Objects) -> Result<(), String> {
        let data = stream(objects, FONT, &format!("/Length1 {}", FONT.len()), true)?;
        let scale = 1000.0 / f32::from(self.face.units_per_em());
        let convert = |d: i16| (f32::from(d) * scale).round() as i32;
        let bb = self.face.global_bounding_box();
        let asc = convert(self.face.ascender());
        let desc = convert(self.face.descender());
        let descriptor = object(
            objects,
            format!(
                "<< /Type /FontDescriptor /FontName /DejaVuSans /Flags 32 /ItalicAngle 0 /Ascent {asc} /Descent {desc} /CapHeight {} /StemV 80 /FontBBox [{} {} {} {}] /FontFile2 {data} 0 R >>",
                convert(self.face.capital_height().unwrap_or(1450)),
                convert(bb.x_min),
                convert(bb.y_min),
                convert(bb.x_max),
                convert(bb.y_max)
            ),
        );
        let mut widths = String::new();
        let mut gids = vec![0, 0];
        let fallback = self.face.glyph_index('□').unwrap_or(ttf_parser::GlyphId(0));
        for &c in &self.chars {
            let glyph = self.face.glyph_index(c).unwrap_or(fallback);
            gids.extend_from_slice(&glyph.0.to_be_bytes());
            let w = (f32::from(
                self.face
                    .glyph_hor_advance(glyph)
                    .unwrap_or(self.face.units_per_em()),
            ) * scale)
                .round() as u32;
            let _ = write!(widths, "{w} ");
        }
        let map = stream(objects, &gids, "", true)?;
        let descendant = object(
            objects,
            format!(
                "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /DejaVuSans /FontDescriptor {descriptor} 0 R /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /W [1 [{widths}]] /CIDToGIDMap {map} 0 R >>"
            ),
        );
        let mut cmap = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /FNS-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0001> <FFFF>\nendcodespacerange\n".to_string();
        for (page, chunk) in self.chars.chunks(100).enumerate() {
            let _ = writeln!(cmap, "{} beginbfchar", chunk.len());
            for (i, &c) in chunk.iter().enumerate() {
                let _ = write!(cmap, "<{:04X}> <", page * 100 + i + 1);
                for unit in c.encode_utf16(&mut [0; 2]) {
                    let _ = write!(cmap, "{unit:04X}");
                }
                cmap.push_str(">\n");
            }
            cmap.push_str("endbfchar\n");
        }
        cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
        let uni = stream(objects, cmap.as_bytes(), "", true)?;
        objects[2] = format!(
            "<< /Type /Font /Subtype /Type0 /BaseFont /DejaVuSans /Encoding /Identity-H /DescendantFonts [{descendant} 0 R] /ToUnicode {uni} 0 R >>").into_bytes();
        Ok(())
    }
}

struct Builder {
    objects: Objects,
    pages: Vec<usize>,
    commands: String,
    pictures: Vec<usize>,
    cursor: f32,
    font: Font,
}

impl Builder {
    fn new() -> Result<Self, String> {
        // Reserve Catalog=1, Pages=2, Font=3.
        Ok(Self {
            objects: vec![Vec::new(); 3],
            pages: Vec::new(),
            commands: String::new(),
            pictures: Vec::new(),
            cursor: TOP,
            font: Font::new()?,
        })
    }
    fn draw(
        &mut self,
        x: f32,
        y: f32,
        point: f32,
        heading: bool,
        line: &str,
    ) -> Result<(), String> {
        if line.is_empty() {
            return Ok(());
        }
        let color = if heading {
            "0.20 0.13 0.36"
        } else {
            "0.13 0.16 0.22"
        };
        let hex = self.font.hex(line)?;
        let _ = writeln!(
            self.commands,
            "{color} rg BT /F1 {point:.2} Tf {x:.2} {y:.2} Td <{hex}> Tj ET"
        );
        Ok(())
    }
    fn line(&mut self, line: &str, point: f32, heading: bool) -> Result<(), String> {
        if self.cursor - point < BOTTOM {
            self.flush()?;
        }
        self.draw(X, self.cursor - point, point, heading, line)?;
        self.cursor -= point * 1.35;
        Ok(())
    }
    fn para(&mut self, s: &str, point: f32, heading: bool) -> Result<(), String> {
        for line in wrap(s, BODY, point, &self.font.face) {
            self.line(&line, point, heading)?;
        }
        self.cursor -= if heading { 9.0 } else { 5.0 };
        Ok(())
    }
    fn image(&mut self, p: &Pic) -> Result<(), String> {
        let (w, h) = fit(p.w, p.h, BODY, 490.0);
        if self.cursor - h - 20.0 < BOTTOM {
            self.flush()?;
        }
        let id = stream(
            &mut self.objects,
            &p.jpeg,
            &format!(
                "/Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width {} /Height {} /Filter /DCTDecode",
                p.w, p.h
            ),
            false,
        )?;
        self.pictures.push(id);
        self.cursor -= h;
        let _ = writeln!(
            self.commands,
            "q {w:.2} 0 0 {h:.2} {X:.2} {:.2} cm /I{id} Do Q",
            self.cursor
        );
        self.cursor -= 9.0;
        if !p.alt.is_empty() {
            self.para(&p.alt, 9.0, false)?;
        }
        Ok(())
    }
    fn flush(&mut self) -> Result<(), String> {
        if self.pages.len() >= MAX_PAGES {
            return Err(TOO_LARGE.into());
        }
        let n = self.pages.len() + 1;
        self.commands
            .push_str("0.84 0.82 0.90 RG 0.65 w 53 43 m 541 43 l S\n");
        self.draw(X, 29.0, 9.0, false, &format!("FNS  /  {n}"))?;
        let commands = std::mem::take(&mut self.commands);
        let id = stream(&mut self.objects, commands.as_bytes(), "", true)?;
        let images = std::mem::take(&mut self.pictures)
            .iter()
            .map(|n| format!("/I{n} {n} 0 R "))
            .collect::<String>();
        self.pages.push(object(&mut self.objects,format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> /XObject << {images} >> >> /Contents {id} 0 R >>")));
        self.cursor = TOP;
        Ok(())
    }
    fn finish(mut self) -> Result<Vec<u8>, String> {
        if !self.commands.is_empty() || self.pages.is_empty() {
            self.flush()?;
        }
        self.font.emit(&mut self.objects)?;
        self.objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>".to_vec();
        let kids: String = self.pages.iter().map(|id| format!("{id} 0 R ")).collect();
        self.objects[1] = format!(
            "<< /Type /Pages /Count {} /Kids [{kids}] >>",
            self.pages.len()
        )
        .into_bytes();
        let mut buffer = b"%PDF-1.7\n%\xE2\xE3\xCF\xD3\n".to_vec();
        let mut xref = Vec::new();
        for (i, object) in self.objects.into_iter().enumerate() {
            xref.push(buffer.len());
            buffer.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
            buffer.extend_from_slice(&object);
            buffer.extend_from_slice(b"\nendobj\n");
        }
        let start = buffer.len();
        let size = xref.len() + 1;
        buffer.extend_from_slice(format!("xref\n0 {size}\n0000000000 65535 f \n").as_bytes());
        for pos in xref {
            buffer.extend_from_slice(format!("{pos:010} 00000 n \n").as_bytes());
        }
        buffer.extend_from_slice(
            format!("trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n")
                .as_bytes(),
        );
        Ok(buffer)
    }
}

pub(super) fn build(doc: &Document) -> Result<Vec<u8>, String> {
    let mut b = Builder::new()?;
    b.para(&doc.title, 25.0, true)?;
    for note in &doc.notes {
        if !note.title.is_empty() && note.title != doc.title {
            if b.cursor - 90.0 < BOTTOM {
                b.flush()?;
            }
            b.cursor -= 6.0;
            b.para(&note.title, 16.0, true)?;
        }
        for item in &note.blocks {
            match item {
                Block::Text(p) => {
                    b.para(&p.plain(), if p.heading { 13.0 } else { 11.5 }, p.heading)?
                }
                Block::Image(pic) => b.image(pic)?,
            }
        }
    }
    b.finish()
}
