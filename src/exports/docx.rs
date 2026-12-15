use super::*;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P: &str = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const WP: &str = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";

fn run(text: &str, style: Style) -> String {
    let mut body = String::new();
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            body.push_str("<w:br/>");
        }
        let _ = write!(body, r#"<w:t xml:space="preserve">{}</w:t>"#, xml(line));
    }
    let flags = [
        (Style::BOLD, "<w:b/>"),
        (Style::ITALIC, "<w:i/>"),
        (Style::UNDERLINE, r#"<w:u w:val="single"/>"#),
        (Style::STRIKE, "<w:strike/>"),
    ];
    let props: String = flags
        .iter()
        .filter_map(|(f, xml)| style.has(*f).then_some(*xml))
        .collect();
    format!("<w:r><w:rPr>{props}</w:rPr>{body}</w:r>")
}

fn para(out: &mut String, style: &str, body: &str) {
    let _ = write!(
        out,
        r#"<w:p><w:pPr><w:pStyle w:val="{style}"/></w:pPr>{body}</w:p>"#
    );
}

fn picture(pic: &Pic, id: usize) -> String {
    let (w, h) = fit(pic.w, pic.h, 590.0, 720.0);
    // 1 CSS pixel at 96dpi = 9,525 EMUs.
    let w = (w * 9525.) as u32;
    let h = (h * 9525.) as u32;
    let alt = xml(&pic.alt);
    format!(
        r#"<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{w}" cy="{h}"/><wp:docPr id="{id}" name="Image {id}" descr="{alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="{P}"><pic:pic><pic:nvPicPr><pic:cNvPr id="{id}" name="Image {id}" descr="{alt}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="I{id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{w}" cy="{h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"#
    )
}

pub(super) fn build(doc: &Document) -> Result<Vec<u8>, String> {
    let mut bundle = Bundle::new();
    let mut body = String::new();
    let mut relationships = rel("Style", "styles", "styles.xml");
    let mut images = 0;
    para(&mut body, "Title", &run(&doc.title, Style::default()));
    for note in &doc.notes {
        if !note.title.is_empty() && note.title != doc.title {
            para(&mut body, "Heading1", &run(&note.title, Style::default()));
        }
        for block in &note.blocks {
            match block {
                Block::Text(p) => {
                    let contents: String = p.runs.iter().map(|r| run(&r.text, r.style)).collect();
                    para(
                        &mut body,
                        if p.heading { "Heading2" } else { "Normal" },
                        &contents,
                    );
                }
                Block::Image(pic) => {
                    images += 1;
                    let image_path = format!("media/image{images}.jpg");
                    bundle.part(&format!("word/{image_path}"), &pic.jpeg)?;
                    relationships.push_str(&rel(&format!("I{images}"), "image", &image_path));
                    para(&mut body, "Normal", &picture(pic, images));
                }
            }
        }
    }
    bundle.part(
        "[Content_Types].xml",
        format!(r#"{XML}<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>"#),
    )?;
    bundle.part("_rels/.rels", root_rels("word/document.xml"))?;
    bundle.part("word/_rels/document.xml.rels", rels(&relationships))?;
    bundle.part(
        "word/document.xml",
        format!(r#"{XML}<w:document xmlns:w="{W}" xmlns:r="{REL}" xmlns:a="{A}" xmlns:wp="{WP}" xmlns:pic="{P}"><w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>"#),
    )?;
    bundle.part(
        "word/styles.xml",
        format!(r#"{XML}<w:styles xmlns:w="{W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:color w:val="242939"/><w:sz w:val="23"/><w:szCs w:val="23"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="110" w:line="285" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:after="290"/></w:pPr><w:rPr><w:b/><w:color w:val="21164A"/><w:sz w:val="46"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="260" w:after="110"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="423075"/><w:sz w:val="31"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="185" w:after="95"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="423075"/><w:sz w:val="26"/></w:rPr></w:style></w:styles>"#),
    )?;
    bundle.finish()
}
