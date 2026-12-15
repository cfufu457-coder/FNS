"""Independent document readability smoke against FNS's exported files."""
import argparse
from pathlib import Path
import math
import subprocess as sp
from zipfile import ZipFile

from docx import Document
from pptx import Presentation
from pypdf import PdfReader


def check_ooxml(path, root):
    with ZipFile(path) as z:
        assert z.testzip() is None
        names=z.namelist()
        assert len(names)==len(set(names))
        assert not any(n.startswith('/') or '..' in n.split('/') or '\\' in n for n in names)
        assert '[Content_Types].xml' in names and root in names, names[:20]
        for n in names:
            if n.endswith('.rels'):
                # Documents generated from local content should not depend on network resources.
                assert b'TargetMode="External"' not in z.read(n), n
        assert not any(n.lower().endswith("vbaproject.bin") for n in names)
        return names


def check_docx(p):
    names=check_ooxml(p,'word/document.xml')
    doc=Document(p)
    paragraphs=[v.text for v in doc.paragraphs]
    text='\n'.join(paragraphs)
    print(p.name, "paragraphs:", len(paragraphs), "images:", len(doc.inline_shapes),
          "editable runs:", sum(len(x.runs) for x in doc.paragraphs))
    assert paragraphs and text
    assert not any('altChunk' in v for v in names)
    return text, len(doc.inline_shapes)


def check_pptx(p):
    check_ooxml(p,'ppt/presentation.xml')
    deck=Presentation(p)
    area=(deck.slide_width,deck.slide_height)
    notes=[]
    pictures=0
    for i,slide in enumerate(deck.slides,1):
        for shape in slide.shapes:
            # Leave a tenth of an inch for deliberate bleed/decor.
            tol=91440
            if shape.has_text_frame and shape.text.strip():
                notes.append(shape.text)
                assert shape.left >= -tol and shape.top >= -tol, (i,shape.name)
                assert shape.left+shape.width <= area[0]+tol and shape.top+shape.height <= area[1]+tol, (i,shape.name,shape.width,shape.height)
            if shape.shape_type == 13:
                pictures+=1
                assert shape.left >= 0 and shape.top >= 0, (i,shape.name)
                assert shape.left+shape.width <= area[0] and shape.top+shape.height <= area[1], (i,shape.name,shape.width,shape.height)
    print(p.name, "slides:",len(deck.slides),"editable text blocks:",len(notes),"images:",pictures)
    assert notes and len(deck.slides)>0
    return '\n'.join(notes), pictures


def check_pdf(p):
    doc=PdfReader(p, strict=True)
    stream=sp.run(['pdftotext','-layout',str(p),'-'],check=True,capture_output=True,text=True)
    text=stream.stdout
    print(p.name, "pages:",len(doc.pages),"text length:",len(text))
    assert len(doc.pages)>=1 and len(text.strip())>0
    for s in doc.pages:
        assert 100<=float(s.mediabox.height)<=3000 and 100<=float(s.mediabox.width)<=3000
    return text, sum(len(page.images) for page in doc.pages)


if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('paths',nargs='+',type=Path)
    cli.add_argument('--contains',action='append',default=[])
    cli.add_argument('--expect-image',action='store_true')
    ns=cli.parse_args()
    for path in ns.paths:
        validators={'.docx':check_docx,'.pptx':check_pptx,'.pdf':check_pdf}
        text,images=validators[path.suffix](path)
        assert not any(word in text for word in ('[object Object]', 'undefined', 'NaN')), text[:200]
        for phrase in ns.contains:
            assert phrase in text, (path,phrase,text[:500])
        if ns.expect_image:
            assert images>0, path
    print('PASS: document structures parse and requested text/images survived')
