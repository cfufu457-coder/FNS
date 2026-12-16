"""Rich-text marker and board-pin regression on the bundled renderer.

CHROMIUM=/path/to/chromium python3 tests/ui/marker_toggle.py
Optionally set WEBKIT to Playwright's pw_run.sh to exercise Linux WebKit too.
Native persistence is replaced with an in-memory bridge on all three platforms.
"""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from mobile_renderer import HOME, STATE

HOSTS = {
    "android": "",
    "windows": """window.chrome=window.chrome||{};
      window.chrome.webview=window.__fnsAndroid;delete window.__fnsAndroid;""",
    "linux": """window.webkit={messageHandlers:{fns:window.__fnsAndroid}};
      delete window.__fnsAndroid;""",
}


def run(browser, platform):
    touch = platform == "android"
    page = browser.new_page(viewport={"width": 360 if touch else 1280, "height": 800},
                            is_mobile=touch, has_touch=touch)
    page.set_default_timeout(10000)
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_bytes()
    errors = []

    def offline(route):
        if route.request.url == HOME:
            route.fulfill(status=200, content_type="text/html; charset=utf-8", body=html)
        else:
            errors.append(route.request.url)
            route.abort()

    def hit(target):
        if touch:
            target.tap()
        elif platform == "linux":
            # WPE headless can throttle animation frames. Use a real pointer
            # at the visual control centre rather than a scripted DOM click.
            rect = target.bounding_box()
            assert rect and rect["width"] > 0 and rect["height"] > 0
            page.mouse.click(rect["x"] + rect["width"]/2, rect["y"] + rect["height"]/2)
        else:
            target.click()

    page.route("**/*", offline)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script(STATE + "\n" + HOSTS[platform])
    page.goto(HOME)
    page.wait_for_function("() => started && !document.body.inert")
    assert page.evaluate("window.fnsWin.platform") == platform
    page.evaluate("document.getElementById('newBoard').click()")
    page.wait_for_function("()=>state.id && !transitioning")
    page.evaluate("document.getElementById('add').click()")
    get = page.locator
    editor, marker = get("#nfEditor"), get("[data-nf-marker]")
    expect(editor).to_be_focused()
    if touch:
        hit(get("#nfDock [data-group=style]"))

    def checked(value):
        expect(marker).to_have_attribute("aria-pressed", value)

    def marked_text():
        return editor.evaluate("""e=>Array.from(e.querySelectorAll('[style]'))
          .filter(n=>n.style.backgroundColor==='rgb(251, 191, 36)')
          .map(n=>n.textContent).join('')""")

    checked("false")
    expect(marker).to_have_attribute("aria-label", "Маркер")
    # Toggling at a caret must not change the document, even the timestamp.
    original_note = page.evaluate("JSON.stringify(focusNote)")
    hit(marker)
    checked("true")
    hit(marker)
    checked("false")
    assert page.evaluate("JSON.stringify(focusNote)") == original_note
    hit(marker)
    page.keyboard.insert_text("один")
    hit(marker)
    checked("false")
    page.keyboard.insert_text("два")
    assert editor.text_content() == "одиндва" and marked_text() == "один"
    assert "0.004" not in editor.inner_html()
    page.keyboard.press("Control+a")
    checked("mixed")
    hit(marker)
    checked("true")
    assert marked_text() == "одиндва"
    hit(marker)
    checked("false")
    assert not marked_text() and page.evaluate("getSelection().toString()") == "одиндва"
    page.keyboard.press("Control+z")
    checked("true")
    assert marked_text() == "одиндва"

    # Keyboard, nested formatting, and a range spanning multiple paragraphs.
    editor.evaluate("""e=>{
      e.innerHTML='<p><b>первый</b></p><p><i>второй</i></p>';
      getSelection().selectAllChildren(e);
    }""")
    checked("false")
    if touch:
        hit(marker)
    else:
        marker.press("Space")
    checked("true")
    assert marked_text() == "первыйвторой"
    hit(marker)
    checked("false")
    assert not marked_text()
    assert editor.locator("b,strong").text_content() == "первый"
    assert editor.locator("i,em").text_content() == "второй"
    editor.evaluate("e=>getSelection().selectAllChildren(e.querySelector('b,strong'))")
    hit(marker)
    editor.evaluate("""e=>{
        const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
        getSelection().collapse(w.nextNode(),2);
    }""")
    checked("true")
    hit(marker)
    checked("false")
    page.keyboard.insert_text("!")
    assert editor.text_content() == "пе!рвыйвторой" and marked_text() == "первый"
    assert "".join(editor.locator("b,strong").all_text_contents()) == "пе!рвый"
    assert "0.004" not in editor.inner_html()
    hit(get("#nfBack"))
    expect(get("#noteFocus")).to_be_hidden()
    page.wait_for_function("()=>persisted===revision")
    saved = page.evaluate("window.qaSnapshot.boards[0].notes[0].html")
    assert "!" in saved and "0.004" not in saved

    # Board pins have separate state and must never leak across modes.
    pins = get(".note [data-nf-pins]")
    more = get(".note .phoneOptions")

    def enter_pins():
        if touch:
            hit(more)
            hit(get("#phoneNoteSheet").get_by_role("button", name="Метки", exact=True))
        else:
            hit(pins)
        expect(pins).to_have_attribute("aria-pressed", "true")

    enter_pins()
    hit(get(".note .editor"))
    expect(get(".mark")).to_have_count(1)
    hit(more if touch else pins)
    expect(pins).to_have_attribute("aria-pressed", "false")
    enter_pins()
    if touch:
        assert page.evaluate("window.__fnsBackNative()")
    else:
        page.keyboard.press("Escape")
    expect(pins).to_have_attribute("aria-pressed", "false")
    enter_pins()
    page.evaluate("linkBtn.click()")
    expect(pins).to_have_attribute("aria-pressed", "false")
    page.evaluate("linkBtn.click()")
    assert page.evaluate("state.notes[0].marks.length===1 && !state.links.length")
    assert page.evaluate("state.notes[0].html") == saved
    page.evaluate("openNoteFocus(state.notes[0],true)")
    assert editor.text_content() == "пе!рвыйвторой" and marked_text() == "первый"
    # Returning to the app or tapping blank paper past the last highlighted
    # character must not silently restart a highlighter.
    if touch:
        hit(get("#nfDock [data-group=style]"))
    else:
        expect(editor).to_be_focused()
    editor.evaluate("e=>{e.focus();e.textContent='финал';getSelection().selectAllChildren(e);}")
    checked("false")
    hit(marker)
    checked("true")
    hit(get("#nfBack"))
    # The test pin is in the preview centre, so reopen off centre.
    box = get(".note .editor").bounding_box()
    pointer = page.touchscreen.tap if touch else page.mouse.click
    pointer(box["x"]+box["width"]*0.25, box["y"]+box["height"]*0.5)
    expect(editor).to_be_visible()
    if touch:
        hit(editor)
    expect(editor).to_be_focused()
    checked("false")
    page.keyboard.insert_text("1")
    assert editor.text_content() == "финал1" and marked_text() == "финал"
    if touch:
        hit(get("#nfDock [data-group=style]"))
    hit(marker)
    page.keyboard.insert_text("2")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    checked("false")
    page.keyboard.insert_text("3")
    assert editor.text_content() == "финал123" and marked_text() == "финал2"
    assert not errors, errors
    page.close()
    print(f"PASS {platform}: typing, ranges, Undo, selection, formatting, pins and persistence")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--disable-gpu"])
        for host in ("windows", "android"):
            run(chrome, host)
        chrome.close()
        if os.getenv("WEBKIT"):
            webkit = pw.webkit.launch(executable_path=os.environ["WEBKIT"])
            run(webkit, "linux")
            webkit.close()
