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
        let pos = xfrm(LEFT, self.cursor, w, h);
        let alt = xml(&p.alt);
        let _ = write!(
            self.shapes,
            r#"<p:pic><p:nvPicPr><p:cNvPr id="{id}" name="Image {img}" descr="{alt}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="Image{img}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{pos}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>"#
        );
        self.cursor += h + 9.0;
        if !p.alt.is_empty() {
            self.text(&p.alt, 11.0, false)?;
        }
        Ok(())
    }
    fn flush(&mut self) -> Result<(), String> {
        if self.slides >= MAX_SLIDES {
            return Err(TOO_LARGE.into());
        }
        self.slides += 1;
        let n = self.slides;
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
        let shapes = std::mem::take(&mut self.shapes);
        let source = format!(
            r#"{XML}<p:sld xmlns:a="{A}" xmlns:r="{REL}" xmlns:p="{PPT}" showMasterSp="0"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"#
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
    if doc.notes.len() != 1 {
        b.start(&doc.title);
        b.flush()?;
    }
    for note in &doc.notes {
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
