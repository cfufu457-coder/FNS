#!/usr/bin/env python3
"""Independent-reader verification of the generated synthetic note and board.
Prerequisites: python-docx, python-pptx, pypdf. Use:
    cargo run --locked --example documents -- /tmp/fns-docs
    python3 tests/verify_documents.py /tmp/fns-docs
"""
from pathlib import Path
from posixpath import dirname, join, normpath
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from docx import Document
from pptx import Presentation
from pypdf import PdfReader


def package(path):
    with ZipFile(path) as z:
        assert z.testzip() is None
        names = set(z.namelist())
        assert len(names) == len(z.namelist())
        for name in names:
            if not name.endswith((".xml", ".rels")):
                continue
            root = ET.fromstring(z.read(name))
            if name.endswith(".rels"):
                prefix = dirname(dirname(name))
                for rel in root:
                    assert rel.get("TargetMode") != "External", rel.attrib
                    target = normpath(join(prefix, rel.attrib["Target"])).lstrip("/")
                    assert target in names, (name, target)


def verify(dir, side):
    for fmt in ("pdf", "docx", "pptx", "txt", "md"):
        path = dir / f"{side}.{fmt}"
        if fmt == "pdf":
            reader = PdfReader(path)
            assert len(reader.pages) >= (2 if side == "board" else 1)
            assert not reader.is_encrypted
            assert len(reader.pages[0].images) == 1
            text = "\n".join(page.extract_text() for page in reader.pages)
        elif fmt == "docx":
            package(path)
            word = Document(path)
            assert len(word.inline_shapes) == 1
            for style in ("bold", "italic", "underline"):
                assert any(getattr(r, style) for item in word.paragraphs for r in item.runs)
            text = "\n".join(item.text for item in word.paragraphs)
        elif fmt == "pptx":
            package(path)
            deck = Presentation(path)
            assert len(deck.slides) >= (3 if side == "board" else 1)
            figures = [shape for slide in deck.slides for shape in slide.shapes if shape.shape_type == 13]
            assert len(figures) == 1 and figures[0].image.content_type == "image/jpeg"
            text = "\n".join(shape.text for slide in deck.slides for shape in slide.shapes if shape.has_text_frame)
        else:
            text = path.read_text(encoding="utf-8")
        assert "План расследования" in text
        assert "Первый шаг" in text and "Второй шаг" in text
        for ghost in ("NO SCRIPT", "Не должно появиться", "invalid.example"):
            assert ghost not in text, (path, ghost)
        if side == "board":
            assert "Доска «Север»" in text and "Последняя строка протокола" in text
        print(f"{path.name}: OK")


if __name__ == "__main__":
    root = Path(sys.argv[1])
    verify(root, "note")
    verify(root, "board")
