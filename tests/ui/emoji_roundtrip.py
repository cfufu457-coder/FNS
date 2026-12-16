"""Old and newly typed Unicode stay intact in saved FNS notes and exports.

CHROMIUM=/path/to/chrome python3 tests/ui/emoji_roundtrip.py [rendered-index.html]
Uses Chromium text input as an IME proxy, not the native Windows emoji panel.
"""
import json
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from smoke import APP, route_offline

TITLE = "Проект 🇺🇳"
OLD_TEXT = "Смена 👨‍👩‍👧‍👦 ❤️"
OLD_MOOD = "😌"
TYPED = "После смены: 👩🏽‍💻 🧑🏿‍🚀 🇯🇵 ✨"
PROFILE = {
    "boards": [{
        "id": "b-old", "name": TITLE, "x": 40, "y": 45, "links": [],
        "notes": [{
            "id": "n-old", "x": 8000, "y": 8000, "w": 250,
            "text": f"{OLD_TEXT}\n{OLD_MOOD}",
            "html": f'<p>{OLD_TEXT}</p><div class="mood" contenteditable="false">{OLD_MOOD}</div>',
        }],
    }],
    "boardLinks": [],
    "settings": {"lang": "ru", "transition": False, "cfufixEnabled": False},
}


def enter_note(page):
    page.locator(".bopen").first.click()
    expect(page.locator("#logo")).to_have_text(TITLE)
    page.locator('#board .note .editor').first.click()
    expect(page.locator("#noteFocus")).to_be_visible()
    editor = page.locator("#nfEditor")
    expect(editor).to_contain_text(OLD_TEXT)
    old = editor.locator(".mood")
    expect(old).to_have_count(1)
    expect(old).to_have_text(OLD_MOOD)
    expect(old).to_have_attribute("contenteditable", "false")
    return editor


def run(browser, html):
    context = browser.new_context(accept_downloads=True, viewport={"width": 1280, "height": 800})
    context.route("**/*", lambda route: route_offline(route, html, None))
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script('localStorage.setItem("detectiveBoardsV2",JSON.stringify('
                         + json.dumps(PROFILE, ensure_ascii=False) + '))')
    try:
        page.goto(APP)
        page.wait_for_function("() => started")
        editor = enter_note(page)
        editor.press("Control+End")
        page.keyboard.press("Enter")
        page.keyboard.insert_text(TYPED)
        expect(editor).to_contain_text(TYPED)
        page.locator("#nfBack").click()
        page.evaluate("() => flushDb()")
        page.reload()
        page.wait_for_function("() => started")
        reopened = enter_note(page)
        expect(reopened).to_contain_text(TYPED)
        page.locator("#nfBack").click()
        with page.expect_download() as downloaded:
            page.locator("#shareBtn").click()
        data = json.loads(downloaded.value.path().read_text(encoding="utf-8"))
        assert data["board"]["name"] == TITLE
        note = data["board"]["notes"][0]
        for exact in (OLD_TEXT, OLD_MOOD, TYPED):
            assert exact in note["text"] and exact in note["html"], note
        assert 'class="mood"' in note["html"]
        assert not errors, errors
    finally:
        context.close()
    print("PASS: existing emoji and legacy mood markup, keyboard Unicode, IndexedDB reopen, exact UTF-8 board export")


if __name__ == "__main__":
    default = Path(__file__).resolve().parents[2] / "assets/index.html"
    html = Path(sys.argv[1] if len(sys.argv)>1 else default).read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM")) as browser:
            run(browser, html)
