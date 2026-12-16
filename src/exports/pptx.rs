use super::*;

const PPT: &str = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const SW: u32 = 12_192_000;
const SH: u32 = 6_858_000;
const LEFT: f32 = 58.0;
const WIDE: f32 = 844.0;
const SAFE: f32 = 780.0;
const TOP: f32 = 61.0;
const END: f32 = 481.0;
const MAX_SLIDES: usize = 600;

fn emu(pt: f32) -> u32 {
    (pt * 12700.0).round() as u32
}
fn xfrm(x: f32, y: f32, w: f32, h: f32) -> String {
    format!(
        r#"<a:xfrm><a:off x="{}" y="{}"/><a:ext cx="{}" cy="{}"/></a:xfrm>"#,
        emu(x),
        emu(y),
        emu(w),
        emu(h)
    )
}
fn textbox(
    id: u32,
    role: &str,
    text: &str,
    y: f32,
    points: f32,
    color: &str,
    bold: bool,
) -> String {
    let point = (points * 100.0).round() as u32;
    let bold = u8::from(bold);
    let text = xml(text);
    let pos = xfrm(LEFT, y, WIDE, points * 1.38);
    format!(
        r#"<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="{role} {id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>{pos}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" anchor="t" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr sz="{point}" b="{bold}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t>{text}</a:t></a:r><a:endParaRPr sz="{point}"/></a:p></p:txBody></p:sp>"#
    )
}
fn rectangle(id: u32, x: f32, y: f32, w: f32, h: f32, color: &str) -> String {
    let pos = xfrm(x, y, w, h);
    format!(
        r#"<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="Rule {id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{pos}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>"#
    )
}

#[derive(Clone, Copy)]
struct Area {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

impl Area {
    fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }
}

struct Palette {
    paper: String,
    ink: &'static str,
    accent: &'static str,
    panel: &'static str,
}

fn palette(background: Option<[u8; 3]>) -> Palette {
    let [r, g, b] = background.unwrap_or([0x20, 0x26, 0x35]);
    let channel = |v: u8| {
        let value = f64::from(v) / 255.0;
        if value <= 0.04045 {
            value / 12.92
        } else {
            ((value + 0.055) / 1.055).powf(2.4)
        }
    };
    let lum = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    let (ink, accent, panel) = if lum >= 0.179 {
        ("000000", "6D49B5", "EEEAF8")
    } else {
        ("FFFFFF", "BDA6FF", "29253B")
    };
    Palette {
        paper: format!("{r:02X}{g:02X}{b:02X}"),
        ink,
        accent,
        panel,
    }
}

fn points_hundredth(points: f32) -> u32 {
    (points * 100.0).round() as u32
}

fn rich_run(out: &mut String, run: &str, style: Style, sz: u32, color: &str) {
    if run.is_empty() {
        return;
    }
    let b = u8::from(style.has(Style::BOLD));
    let i = u8::from(style.has(Style::ITALIC));
    let u = if style.has(Style::UNDERLINE) {
        "sng"
    } else {
        "none"
    };
    let strike = if style.has(Style::STRIKE) {
        "sngStrike"
    } else {
        "noStrike"
    };
    for (n, line) in run.split('\n').enumerate() {
        if n != 0 {
            out.push_str("<a:br/>");
        }
        if !line.is_empty() {
            let _ = write!(
                out,
                r#"<a:r><a:rPr sz="{sz}" b="{b}" i="{i}" u="{u}" strike="{strike}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t xml:space="preserve">{}</a:t></a:r>"#,
                xml(line)
            );
        }
    }
}

fn slide_box(id: u32, role: &str, area: Area, paragraphs: &str, centered: bool) -> String {
    let pos = xfrm(area.x, area.y, area.w, area.h);
    let anchor = if centered { "ctr" } else { "t" };
    format!(
        r#"<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="{role} {id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>{pos}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="{anchor}" lIns="0" rIns="0" tIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>{paragraphs}</p:txBody></p:sp>"#
    )
}

fn bullet_prefix(line: &str) -> usize {
    ["• ", "- ", "* "]
        .into_iter()
        .find(|marker| line.starts_with(*marker))
        .map_or(0, str::len)
}

fn body_paragraphs(paras: &[&Para], points: f32, ink: &str) -> String {
    let mut out = String::new();
    for para in paras {
        let mut skip = bullet_prefix(&para.plain());
        let size = points_hundredth(if para.heading { points + 2.0 } else { points });
        if skip != 0 {
            out.push_str(r#"<a:p><a:pPr marL="278000" indent="-220000"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcAft><a:spcPts val="480"/></a:spcAft><a:buFont typeface="Calibri"/><a:buChar char="•"/></a:pPr>"#);
        } else {
            out.push_str(r#"<a:p><a:pPr><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcAft><a:spcPts val="480"/></a:spcAft><a:buNone/></a:pPr>"#);
        }
        for r in &para.runs {
            let used = skip.min(r.text.len());
            skip -= used;
            rich_run(&mut out, &r.text[used..], r.style, size, ink);
        }
        let _ = write!(out, r#"<a:endParaRPr sz="{size}"/></a:p>"#);
    }
    out
}

fn body_size(paras: &[&Para], area: Area, font: &ttf_parser::Face<'_>) -> f32 {
    // Conservative text geometry plus editable PowerPoint auto-fit. Never
    // slice the paragraphs to fit: user text stays inside this one slide.
    for pt in [24.0, 21.0, 18.0, 15.0, 12.0, 9.0, 7.0] {
        let needed = paras
            .iter()
            .map(|p| {
                let text = p.plain();
                let bullet = bullet_prefix(&text);
                let width = if bullet == 0 { area.w } else { area.w - 24.0 };
                let size = if p.heading { pt + 2.0 } else { pt };
                let lines = wrap(&text[bullet..], width * 0.94, size, font).len().max(1);
                lines as f32 * size * 1.2 + 4.8
            })
            .sum::<f32>();
        if needed <= area.h {
            return pt;
        }
    }
    7.0
}

struct Builder {
    zip: Bundle,
    slides: usize,
    pictures: usize,
    shapes: String,
    next_shape: u32,
    relationships: String,
    cursor: f32,
    title: String,
    name: String,
    font: ttf_parser::Face<'static>,
    paper: String,
    presentation: bool,
}

impl Builder {
    fn new(title: &str) -> Result<Self, String> {
        Ok(Self {
            zip: Bundle::new(),
            slides: 0,
            pictures: 0,
            shapes: String::new(),
            next_shape: 2,
            relationships: String::new(),
            cursor: TOP,
            title: title.into(),
            name: String::new(),
            font: face()?,
            paper: "FFFFFF".into(),
            presentation: false,
        })
    }
    fn id(&mut self) -> u32 {
        let n = self.next_shape;
        self.next_shape += 1;
        n
    }
    fn draw(&mut self, role: &str, line: &str, y: f32, pt: f32, color: &str, bold: bool) {
        if line.is_empty() {
            return;
        }
        let id = self.id();
        self.shapes
            .push_str(&textbox(id, role, line, y, pt, color, bold));
    }
    fn start(&mut self, name: &str) {
        self.presentation = false;
        self.paper = "FFFFFF".into();
        self.cursor = TOP;
        self.name = name.to_owned();
        self.next_shape = 2;
        self.relationships = rel("Layout", "slideLayout", "../slideLayouts/blank.xml");
        let id = self.id();
        self.shapes
            .push_str(&rectangle(id, LEFT, 40.0, 66.0, 3.0, "8159CE"));
        let name = if name.is_empty() {
            self.title.as_str()
        } else {
            name
        };
        for line in wrap(name, SAFE, 30.0, &self.font) {
            self.draw("Title", &line, self.cursor, 30.0, "261A4C", true);
            self.cursor += 39.0;
        }
        self.cursor += 11.0;
    }
    fn more(&mut self) -> Result<(), String> {
        let name = self.name.clone();
        self.flush()?;
        self.start(&name);
        Ok(())
    }
    fn text(&mut self, text: &str, pt: f32, heading: bool) -> Result<(), String> {
        let spacing = pt * 1.36;
        for line in wrap(text, SAFE, pt, &self.font) {
            if self.cursor + spacing > END {
                self.more()?;
            }
            self.draw(
                if heading { "Heading" } else { "Text" },
                &line,
                self.cursor,
                pt,
                if heading { "492E85" } else { "252C3B" },
                heading,
            );
            self.cursor += spacing;
        }
        self.cursor += 6.0;
        Ok(())
    }
    fn picture(&mut self, p: &Pic) -> Result<(), String> {
        let (w, h) = fit(p.w, p.h, WIDE, 260.0);
        if self.cursor + h + 30.0 > END {
            self.more()?;
        }
        // A very long title can consume much of the continuation header.
        let (w, h) = fit(p.w, p.h, w, (END - self.cursor - 18.0).max(1.0).min(h));
        self.place_picture(p, Area::new(LEFT, self.cursor, w, h))?;
        self.cursor += h + 9.0;
        if !p.alt.is_empty() {
            self.text(&p.alt, 11.0, false)?;
        }
        Ok(())
    }
    fn place_picture(&mut self, p: &Pic, area: Area) -> Result<(), String> {
        self.pictures += 1;
        let img = self.pictures;
        self.zip
            .part(&format!("ppt/media/fns{img}.jpeg"), &p.jpeg)?;
        self.relationships.push_str(&rel(
            &format!("Image{img}"),
            "image",
            &format!("../media/fns{img}.jpeg"),
        ));
        let id = self.id();
        let pos = xfrm(area.x, area.y, area.w, area.h);
        let alt = xml(&p.alt);
        let _ = write!(
            self.shapes,
            r#"<p:pic><p:nvPicPr><p:cNvPr id="{id}" name="Image {img}" descr="{alt}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="Image{img}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{pos}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>"#
        );
        Ok(())
    }
    fn authored(&mut self, note: &Note, spec: &SlideSpec) -> Result<(), String> {
        self.presentation = true;
        self.next_shape = 2;
        self.relationships = rel("Layout", "slideLayout", "../slideLayouts/blank.xml");
        let colors = palette(spec.background);
        self.paper = colors.paper;
        let centered = spec.layout == SlideLayout::Title;
        let title = if centered {
            Area::new(LEFT, 185.0, WIDE, 173.0)
        } else {
            Area::new(LEFT, 53.0, WIDE, 79.0)
        };
        let line = self.id();
        self.shapes.push_str(&rectangle(
            line,
            if centered { 441.0 } else { LEFT },
            if centered { 176.0 } else { 40.0 },
            78.0,
            3.0,
            colors.accent,
        ));
        if !note.title.is_empty() {
            let mut p = format!(
                r#"<a:p><a:pPr algn="{}"><a:buNone/></a:pPr>"#,
                if centered { "ctr" } else { "l" }
            );
            let size = if centered { 4400 } else { 3400 };
            rich_run(&mut p, &note.title, Style(Style::BOLD), size, colors.ink);
            let _ = write!(p, r#"<a:endParaRPr sz="{size}"/></a:p>"#);
            let id = self.id();
            self.shapes
                .push_str(&slide_box(id, "Slide title", title, &p, centered));
        }
        if centered {
            return self.flush();
        }
        let photo = spec
            .layout
            .shows_image()
            .then(|| {
                note.blocks.iter().find_map(|block| {
                    if let Block::Image(pic) = block {
                        Some(pic)
                    } else {
                        None
                    }
                })
            })
            .flatten();
        let body = if let Some(pic) = photo {
            let left_photo = spec.layout == SlideLayout::ImageLeft;
            let frame = Area::new(if left_photo { LEFT } else { 506.0 }, 151.0, 396.0, 336.0);
            let panel = self.id();
            self.shapes.push_str(&rectangle(
                panel,
                frame.x,
                frame.y,
                frame.w,
                frame.h,
                colors.panel,
            ));
            let scale = ((frame.w - 20.0) / pic.w as f32).min((frame.h - 20.0) / pic.h as f32);
            let (w, h) = (pic.w as f32 * scale, pic.h as f32 * scale);
            self.place_picture(
                pic,
                Area::new(
                    frame.x + (frame.w - w) * 0.5,
                    frame.y + (frame.h - h) * 0.5,
                    w,
                    h,
                ),
            )?;
            Area::new(if left_photo { 482.0 } else { LEFT }, 151.0, 420.0, 336.0)
        } else {
            Area::new(LEFT, 151.0, WIDE, 336.0)
        };
        let paras: Vec<_> = note
            .blocks
            .iter()
            .filter_map(|block| {
                if let Block::Text(p) = block {
                    Some(p)
                } else {
                    None
                }
            })
            .collect();
        if !paras.is_empty() {
            let pt = body_size(&paras, body, &self.font);
            let text = body_paragraphs(&paras, pt, colors.ink);
            let id = self.id();
            self.shapes
                .push_str(&slide_box(id, "Slide body", body, &text, false));
        }
        self.flush()
    }
    fn flush(&mut self) -> Result<(), String> {
        if self.slides >= MAX_SLIDES {
            return Err(TOO_LARGE.into());
        }
        self.slides += 1;
        let n = self.slides;
        if !self.presentation {
            let id = self.id();
            self.shapes
                .push_str(&rectangle(id, LEFT, 502.0, WIDE, 0.8, "DDD4EE"));
            // Keep the footer independent of user note length.
            self.draw(
                "Footer",
                &format!("FNS  /  {n}"),
                509.0,
                10.0,
                "574971",
                false,
            );
        }
        let shapes = std::mem::take(&mut self.shapes);
        let paper = &self.paper;
        let source = format!(
            r#"{XML}<p:sld xmlns:a="{A}" xmlns:r="{REL}" xmlns:p="{PPT}" showMasterSp="0"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="{paper}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"#
        );
        self.zip.part(&format!("ppt/slides/slide{n}.xml"), source)?;
        self.zip.part(
            &format!("ppt/slides/_rels/slide{n}.xml.rels"),
            rels(&self.relationships),
        )?;
        Ok(())
    }
    fn finish(mut self) -> Result<Vec<u8>, String> {
        let mut types = skeleton(&mut self.zip)?;
        let mut pres_rels = rel("Master", "slideMaster", "slideMasters/slideMaster1.xml");
        let mut ids = String::new();
        for n in 1..=self.slides {
            let _ = write!(
                types,
                r#"<Override PartName="/ppt/slides/slide{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
            );
            pres_rels.push_str(&rel(
                &format!("S{n}"),
                "slide",
                &format!("slides/slide{n}.xml"),
            ));
            let _ = write!(ids, r#"<p:sldId id="{}" r:id="S{n}"/>"#, 255 + n);
        }
        types.push_str("</Types>");
        self.zip.part("[Content_Types].xml", types)?;
        self.zip
            .part("_rels/.rels", root_rels("ppt/presentation.xml"))?;
        self.zip
            .part("ppt/_rels/presentation.xml.rels", rels(&pres_rels))?;
        self.zip.part("ppt/presentation.xml",format!(r#"{XML}<p:presentation xmlns:a="{A}" xmlns:r="{REL}" xmlns:p="{PPT}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="Master"/></p:sldMasterIdLst><p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx="{SW}" cy="{SH}" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#))?;
        self.zip.finish()
    }
}

fn skeleton(zip: &mut Bundle) -> Result<String, String> {
    let empty_tree = r#"<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>"#;
    let color_map = r#"<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>"#;
    zip.part("ppt/slideMasters/slideMaster1.xml", format!(r#"{XML}<p:sldMaster xmlns:p="{PPT}" xmlns:a="{A}" xmlns:r="{REL}"><p:cSld>{empty_tree}</p:cSld>{color_map}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="Layout"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>"#))?;
    zip.part(
        "ppt/slideMasters/_rels/slideMaster1.xml.rels",
        rels(
            &[
                rel("Layout", "slideLayout", "../slideLayouts/blank.xml"),
                rel("Theme", "theme", "../theme/theme1.xml"),
            ]
            .concat(),
        ),
    )?;
    zip.part("ppt/slideLayouts/blank.xml", format!(r#"{XML}<p:sldLayout xmlns:p="{PPT}" xmlns:a="{A}" xmlns:r="{REL}" type="blank" preserve="1"><p:cSld name="Blank">{empty_tree}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"#))?;
    zip.part(
        "ppt/slideLayouts/_rels/blank.xml.rels",
        rels(&rel(
            "Master",
            "slideMaster",
            "../slideMasters/slideMaster1.xml",
        )),
    )?;
    let colors: String = [
        ("dk1", "181325"),
        ("lt1", "FFFFFF"),
        ("dk2", "261A4C"),
        ("lt2", "F5F1FC"),
        ("accent1", "8159CE"),
        ("accent2", "D97AB4"),
        ("accent3", "6573CF"),
        ("accent4", "2C9288"),
        ("accent5", "BD781D"),
        ("accent6", "809A3C"),
        ("hlink", "2E5CC4"),
        ("folHlink", "664B95"),
    ]
    .iter()
    .map(|(tag, c)| format!(r#"<a:{tag}><a:srgbClr val="{c}"/></a:{tag}>"#))
    .collect();
    let fill = r#"<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>"#;
    let fills = fill.repeat(3);
    let lines: String = [6350, 12700, 19050]
        .into_iter()
        .map(|width| format!(r#"<a:ln w="{width}">{fill}<a:prstDash val="solid"/></a:ln>"#))
        .collect();
    let effects = "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3);
    let fonts = r#"<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>"#;
    zip.part("ppt/theme/theme1.xml",format!(r#"{XML}<a:theme xmlns:a="{A}" name="FNS"><a:themeElements><a:clrScheme name="FNS">{colors}</a:clrScheme><a:fontScheme name="FNS"><a:majorFont>{fonts}</a:majorFont><a:minorFont>{fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="FNS"><a:fillStyleLst>{fills}</a:fillStyleLst><a:lnStyleLst>{lines}</a:lnStyleLst><a:effectStyleLst>{effects}</a:effectStyleLst><a:bgFillStyleLst>{fills}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"#))?;
    Ok(format!(
        r#"{XML}<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/blank.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>"#
    ))
}

pub(super) fn build(doc: &Document) -> Result<Vec<u8>, String> {
    let mut b = Builder::new(&doc.title)?;
    if doc.notes.is_empty()
        || (doc.notes.len() > 1 && doc.notes.iter().any(|note| note.slide.is_none()))
    {
        b.start(&doc.title);
        b.flush()?;
    }
    for note in &doc.notes {
        if let Some(spec) = &note.slide {
            b.authored(note, spec)?;
            continue;
        }
        b.start(&note.title);
        for block in &note.blocks {
            match block {
                Block::Text(p) => {
                    b.text(&p.plain(), if p.heading { 19.0 } else { 17.0 }, p.heading)?
                }
                Block::Image(pic) => b.picture(pic)?,
            }
        }
        b.flush()?;
    }
    b.finish()
}

#[cfg(test)]
mod presentation_tests {
    use super::*;
    use serde_json::json;
    use std::io::Read;

    fn image(w: u32, h: u32) -> String {
        let pixels = vec![156; (w * h * 3) as usize];
        let mut bytes = Vec::new();
        JpegEncoder::new(&mut bytes)
            .write_image(&pixels, w, h, image::ExtendedColorType::Rgb8)
            .unwrap();
        format!(
            "data:image/jpeg;base64,{}",
            general_purpose::STANDARD.encode(bytes)
        )
    }

    fn part(bundle: &mut zip::ZipArchive<Cursor<Vec<u8>>>, path: &str) -> String {
        let mut text = String::new();
        bundle
            .by_name(path)
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        text
    }

    #[test]
    fn authored_slides_keep_exact_pages_bullets_background_and_photo_positions() {
        let img = image(120, 45);
        let desc =
            format!(r#"<p>Preview text</p><figure><img alt="duplicate" src="{img}"></figure>"#);
        let input = json!({"title":"Draft deck","notes":[
            {"presentation":true,"layout":"title","title":"Our plan","html":"<p>Hidden title body</p>","image":img},
            {"presentation":true,"layout":"text","title":"Checklist","html":"<ul><li><b>Book</b> time</li><li>Send &amp; share</li></ul>","background":"#faf2e1","image":img},
            {"presentation":true,"layout":"image-left","title":"Photo left","html":desc,"image":img},
            {"presentation":true,"layout":"image-right","title":"Photo right","html":"<p>Right body</p>","image":img},
            {"presentation":true,"layout":"image-right","title":"No photo","html":"<p>Full width fallback</p>"}
        ]});
        let mut zip = zip::ZipArchive::new(Cursor::new(render("pptx", &input).unwrap())).unwrap();
        let order = part(&mut zip, "ppt/presentation.xml");
        assert_eq!(order.matches("<p:sldId id=").count(), 5);
        let intro = part(&mut zip, "ppt/slides/slide1.xml");
        assert!(intro.contains("Our plan") && intro.contains("202635"));
        assert!(intro.contains("algn=\"ctr\"") && !intro.contains("Hidden title body"));
        assert!(!intro.contains("<p:pic>"));
        let list = part(&mut zip, "ppt/slides/slide2.xml");
        assert_eq!(list.matches("<a:buChar char=\"•\"/>").count(), 2);
        assert!(list.contains("FAF2E1") && list.contains("Send &amp; share"));
        assert!(list.contains("<a:normAutofit/>") && !list.contains("<p:pic>"));
        for (page, x) in [(3, emu(68.0)), (4, emu(516.0))] {
            let source = part(&mut zip, &format!("ppt/slides/slide{page}.xml"));
            assert_eq!(source.matches("<p:pic>").count(), 1);
            let picture = source.split_once("<p:pic>").unwrap().1;
            assert!(picture.contains(&format!("<a:off x=\"{x}\"")));
            assert!(picture.contains(&format!(
                "<a:ext cx=\"{}\" cy=\"{}\"",
                emu(376.0),
                emu(141.0)
            )));
            let rels = part(&mut zip, &format!("ppt/slides/_rels/slide{page}.xml.rels"));
            assert_eq!(rels.matches("/image\"").count(), 1);
            assert!(!rels.contains("TargetMode=\"External\""));
        }
        let fallback = part(&mut zip, "ppt/slides/slide5.xml");
        assert!(fallback.contains("Full width fallback") && !fallback.contains("<p:pic>"));
        assert!(zip.by_name("ppt/media/fns3.jpeg").is_err());
    }

    #[test]
    fn long_slide_keeps_last_words_and_legacy_note_still_gets_continuations() {
        let body = format!(
            "{}<p>End of slide 42</p>",
            "<p>Some content for the main body.</p>".repeat(150)
        );
        let view =
            json!({"title":"Deck","notes":[{"presentation":true,"title":"One","html":body}]});
        let mut zi = zip::ZipArchive::new(Cursor::new(render("pptx", &view).unwrap())).unwrap();
        let single = part(&mut zi, "ppt/slides/slide1.xml");
        assert!(single.contains("End of slide 42") && single.contains("<a:normAutofit/>"));
        assert!(zi.by_name("ppt/slides/slide2.xml").is_err());
        let legacy = json!({"title":"Notes","notes":[{"title":"One","html":body}]});
        let mut zl = zip::ZipArchive::new(Cursor::new(render("pptx", &legacy).unwrap())).unwrap();
        assert!(part(&mut zl, "ppt/slides/slide2.xml").contains("FNS  /  2"));
    }

    #[test]
    fn presentation_fields_are_typed_and_untrusted_photos_are_not_followed() {
        let mut note = json!({"presentation":true,"title":"Photo","html":"<p>Body</p>"});
        for (key, bad) in [
            ("layout", json!("custom")),
            ("background", json!("#F0F0F0")),
            ("image", json!("https://example.invalid/photo.jpeg")),
            ("image", json!(image(961, 10))),
        ] {
            note[key] = bad;
            assert!(
                render("pptx", &json!({"title":"Deck","notes":[note]})).is_err(),
                "{key}"
            );
            note.as_object_mut().unwrap().remove(key);
        }
    }
}
