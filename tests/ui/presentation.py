"""Editable slide notes and export IPC on the bundled renderer (simulated host)."""
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from studio import mount


def run(browser, html, host, dims):
    p, errors, blocked = mount(browser, dims, host, html, touch=host == "android")
    l = p.locator
    try:
        if host == "android":
            l(".bopen").first.tap()
        else:
            l(".bopen").first.click()
        expect(l("#wrap")).to_be_visible()
        p.evaluate("openNoteFocus(state.notes[0],true)")
        mode = l("#fnsNoteEditorMode")
        editor = l("#nfEditor")
        expect(mode).to_have_value("document")
        original = editor.inner_html()
        l("#fnsDocNote").click()
        expect(l("#fnsDocExportFormat")).to_have_value("docx")
        l("#fnsDocCancel").click()

        mode.select_option("presentation")
        stage = l("#fnsPresentation")
        title = l("#fnsSlideTitle")
        body = l("#fnsSlideBody")
        slides = l("#fnsSlideList button")
        expect(stage).to_be_visible()
        expect(editor).to_be_hidden()
        expect(slides).to_have_count(1)
        assert stage.evaluate("e=>e.getBoundingClientRect().right<=innerWidth+1")
        title.fill("🌟" * 170)
        assert len(title.input_value()) == 160
        title.fill("Первый 👩🏽‍💻")
        body.fill("Данные <tag> & символы\nВторая строка")
        l("#fnsSlideAdd").click()
        expect(slides).to_have_count(2)
        title.fill("Второй")
        body.fill("Следующий слайд")
        l("#fnsSlideUp").click()
        expect(l("#fnsSlideList .ps-slide-title")).to_have_text(["Второй", "Первый 👩🏽‍💻"])
        expect(slides.first).to_have_attribute("aria-current", "true")

        l("#fnsSlideAdd").click()
        title.fill("Временный")
        expect(slides).to_have_count(3)
        l("#fnsSlideRemove").click()
        expect(l("#fnsSlideConfirm")).to_be_visible()
        p.keyboard.press("Escape")
        expect(l("#fnsSlideConfirm")).to_be_hidden()
        expect(stage).to_be_visible()
        expect(slides).to_have_count(3)
        l("#fnsSlideRemove").click()
        l("#fnsSlideDeleteConfirm").click()
        expect(l("#fnsSlideList .ps-slide-title")).to_have_text(["Второй", "Первый 👩🏽‍💻"])
        body.press("Control+s")
        p.wait_for_function("""() => {
          const notes=qaWorkspace.boards[0].notes;
          return notes[0].slides?.length===2 && notes[0].slides[0].title==='Второй';
        }""")
        assert p.evaluate("qaWorkspace.boards[0].notes[0].html") == original

        l("#fnsDocNote").click()
        expect(l("#fnsDocExportFormat")).to_have_value("pptx")
        l("#fnsDocSave").click()
        p.wait_for_function("() => qaRequests.filter(q=>q.cmd==='export').length===1")
        request = p.evaluate("qaRequests.find(q=>q.cmd==='export').data")
        assert request["format"] == "pptx", request
        payload = request["content"]["notes"]
        assert [x["title"] for x in payload] == ["Второй", "Первый 👩🏽‍💻"], payload
        assert payload[1]["html"] == "<p>Данные &lt;tag&gt; &amp; символы</p><p>Вторая строка</p>"
        assert "Сценарий ролика" not in repr(payload)

        l("#fnsDocNote").click()
        expect(l("#fnsDocExportFormat")).to_have_value("pptx")
        l("#fnsDocExportFormat").select_option("txt")
        l("#fnsDocRememberFormat").check()
        l("#fnsDocSave").click()
        p.wait_for_function("() => qaWorkspace.boards[0].notes[0].exportFormat==='txt'")
        l("#fnsDocNote").click()
        expect(l("#fnsDocExportFormat")).to_have_value("txt")
        l("#fnsDocCancel").click()

        mode.select_option("document")
        expect(stage).to_be_hidden()
        expect(editor).to_be_visible()
        assert editor.inner_html() == original
        mode.select_option("presentation")
        expect(l("#fnsSlideList .ps-slide-title")).to_have_text(["Второй", "Первый 👩🏽‍💻"])
        p.evaluate("flushDb()")
        backup = p.evaluate("makeWorkspace()")
        restored = backup["boards"][0]["notes"][0]
        assert restored["html"] == original and restored["exportFormat"] == "txt"
        assert restored["editorMode"] == "presentation" and len(restored["slides"]) == 2
        assert not errors and not blocked, (errors, blocked)
        print(f"PASS {host} {dims}: slide mode, edit/reorder/delete, preserved document, PPTX model, remembered format, backup")
    finally:
        p.context.close()


if __name__ == "__main__":
    default = Path(__file__).resolve().parents[2] / "assets/index.html"
    html = Path(sys.argv[1] if len(sys.argv)>1 else default).read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM")) as browser:
            run(browser, html, "windows", (1280, 800))
            run(browser, html, "linux", (561, 600))
            run(browser, html, "android", (390, 844))
