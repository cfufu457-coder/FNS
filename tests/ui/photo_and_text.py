"""Non-destructive mixed photo/text cards across Android, Windows and Linux.

    cargo build --locked --example ipc_smoke
    python3 tools/render_ui.py --android --output /tmp/phone.html
    CHROMIUM=/path/to/chrome python3 tests/ui/photo_and_text.py --android /tmp/phone.html

The real renderer and Rust persistence are used in empty temporary workspaces.
Playwright drives the UI, supplying an image to the file chooser. It does not
exercise OS gallery permissions, IME integration, or a physical device.
"""
import argparse
import hashlib
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from cross_device import Device, open_device
from smoke import PIXEL

ROOT = Path(__file__).resolve().parents[2]
PROFILE = {
    "boards": [{"id": "test", "name": "Фото", "x": 20, "y": 45, "notes": [], "links": []}],
    "boardLinks": [],
    "settings": {"lang": "ru", "transition": False, "askTrain": False, "cutsceneOn": False,
                 "cfufixEnabled": False, "cfufixTourDone": True},
}
CAPTION = "Мой снимок"
TAIL = "Вид с моста"


def saved(page):
    page.wait_for_function("() => persisted === revision && !pendingJobs.size && !savePending")


def preview(card, src, caption):
    """Check that the photo has decoded and is not buried below clipped text."""
    expect(card).to_be_visible()
    img = card.locator("img")
    expect(img).to_have_count(1)
    expect(img).to_have_attribute("src", src)
    expect(img).to_be_in_viewport(ratio=0.8)
    assert img.evaluate("async el => { await el.decode(); return el.naturalWidth > 0; }")
    expect(card).not_to_contain_text("Пустая заметка")
    if caption:
        expect(card).to_contain_text(CAPTION)
        # A visible card can still contain text hidden under a large photo.
        assert card.evaluate("""(card, needle) => {
            const nodes = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
            for (let node; (node = nodes.nextNode());) {
                const index = node.data.indexOf(needle);
                if (index < 0) continue;
                const range = document.createRange();
                range.setStart(node, index); range.setEnd(node, index + 1);
                const r = range.getBoundingClientRect();
                const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return r.width > 0 && r.height > 0 && card.contains(el) &&
                    (node.parentElement === el || node.parentElement.contains(el));
            }
            return false;
        }""", CAPTION)


def exercise(browser, html, host, text_first, width):
    phone = host.kind == "android"
    host.seed(PROFILE)
    page, errors = open_device(browser, html, host)
    try:
        page.set_viewport_size({"width": width, "height": 720 if phone else 850})
        loc = page.locator

        def hit(selector):
            button = loc(selector)
            button.tap() if phone else button.click()

        def board():
            hit('.bcard[data-id="test"] .bopen')
            expect(loc("#hub")).to_be_hidden()

        def snapshots(caption):
            if phone:
                preview(loc(".pocket-note-row"), src, caption)
                hit("#pocketCanvas")
            preview(loc("#board .note .editor"), src, caption)
            hit("#home")
            if phone:
                hit("#fmNotes")
            else:
                if not loc("#navNotes").is_visible():
                    loc("#navToggle").press("Enter")
                hit("#navNotes")
            preview(loc(".fns-note-preview"), src, caption)
            hit(".fns-note-preview")
            expect(editor.locator(".doc-img img")).to_have_attribute("src", src)

        board()
        hit("#pocketAdd" if phone else "#add")
        editor = loc("#nfEditor")
        expect(editor).to_be_editable()
        if text_first:
            editor.fill(CAPTION)
            editor.press("Control+a")
            assert page.evaluate("getSelection().toString()") == CAPTION
        hit("#nfDock [data-group=insert]" if phone else "#nfMoreTools")
        with page.expect_file_chooser() as picker:
            hit("#nfTools [data-fns-icon=photo]")
        picker.value.set_files({"name": "test.png", "mimeType": "image/png", "buffer": PIXEL})
        original = editor.locator(".doc-img img")
        expect(original).to_have_count(1)
        src = original.get_attribute("src")
        assert src.startswith("data:image/jpeg;base64,")
        if text_first:
            expect(editor).to_contain_text(CAPTION)
        else:
            # Exercise the former false “empty note” state, not just insertion
            # into an editor with the caret already active.
            hit("#nfBack")
            saved(page)
            snapshots(False)

        # Place the caret in the existing editable paragraph, not on the
        # non-editable figure or in a toolbar that just opened the note.
        hit("#nfEditor p:last-child")
        page.keyboard.insert_text(TAIL if text_first else CAPTION + " " + TAIL)
        expect(editor).to_contain_text(CAPTION)
        expect(editor).to_contain_text(TAIL)
        expect(original).to_have_attribute("src", src)
        hit("#nfBack")
        saved(page)
        note, = host.snapshot()["boards"][0]["notes"]
        assert note["html"].count(src) == 1
        assert CAPTION in note["html"] and TAIL in note["html"]
        if not text_first:
            preview(loc(".fns-note-preview"), src, True)
        elif phone:
            preview(loc(".pocket-note-row"), src, True)
        else:
            preview(loc("#board .note .editor"), src, True)

        page.reload()
        expect(loc("#hub")).to_be_visible()
        board()
        snapshots(True)
        expect(editor).to_contain_text(CAPTION)
        expect(editor).to_contain_text(TAIL)
        # Explicitly removing the photo must drop only the thumbnail.
        hit('#nfEditor button[data-act="del"]')
        hit("#nfBack")
        saved(page)
        card = loc(".fns-note-preview")
        expect(card).to_be_visible()
        expect(card).to_contain_text(CAPTION)
        expect(card.locator("img")).to_have_count(0)
        final, = host.snapshot()["boards"][0]["notes"]
        assert final["id"] == note["id"] and src not in final["html"]
        assert CAPTION in final["html"] and TAIL in final["html"]
        assert not errors, errors
    finally:
        page.context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--android", type=Path, required=True)
    parser.add_argument("--desktop", type=Path, default=ROOT / "assets/index.html")
    parser.add_argument("--ipc", type=Path, default=ROOT / "target/debug/examples/ipc_smoke")
    args = parser.parse_args()
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
            for platform, width in [("android", 320), ("android", 393), ("windows", 1280), ("linux", 1200)]:
                html = (args.android if platform == "android" else args.desktop).read_bytes()
                print(platform, width, hashlib.sha256(html).hexdigest())
                for text_first in (True, False):
                    with tempfile.TemporaryDirectory(prefix="fns-mixed-") as directory:
                        host = Device(args.ipc, directory, platform)
                        try:
                            exercise(browser, html.decode("utf-8"), host, text_first, width)
                        finally:
                            host.close()
                    print("PASS:", "selected text then photo" if text_first else "photo then text",
                          "→ card, reload, Notes, reopen and remove photo only")


if __name__ == "__main__":
    main()
