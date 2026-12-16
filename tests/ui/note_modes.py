"""Per-note modes, new-note defaults, and version-gated transfer in FNS."""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from atlas_ui import open_settings
from studio import mount


def run(browser, html, host, dims):
    page, errors, blocked=mount(browser,dims,host,html,touch=host=="android")
    q=page.locator
    try:
        # Preferences configure subsequent notes, never the existing archive.
        open_settings(page)
        q("#fnsNewNoteDefaults summary").click()
        q("#fnsDefaultEditorMode").select_option("presentation")
        q("#fnsDefaultExportFormat").select_option("pdf")
        q("#fnsDefaultNoteTemplate").select_option("paper")
        q("#fnsDefaultNotePaperLines").uncheck()
        page.keyboard.press("Escape")
        if q("#themePanel").is_visible():
            assert page.evaluate("window.__fnsBackNative()")
        assert page.evaluate("db.boards[0].notes.every(n=>!n.editorMode&&!n.exportFormat)")
        page.evaluate("enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true)")
        mode=q("#fnsNoteEditorMode")
        editor=q("#nfEditor")
        expect(mode).to_have_value("document")
        expect(editor).to_be_visible()
        editor.fill("Original document")
        mode.select_option("presentation")
        expect(q("#fnsPresentation")).to_be_visible()
        expect(editor).to_be_hidden()
        q("#fnsSlideTitle").fill("Слайд один")
        q("#fnsSlideBody").fill("Текст с углами < > 🎞️")
        mode.select_option("document")
        expect(q("#fnsPresentation")).to_be_hidden()
        expect(editor).to_contain_text("Original document")
        mode.select_option("presentation")
        expect(q("#fnsSlideTitle")).to_have_value("Слайд один")
        expect(q("#fnsSlideBody")).to_have_value("Текст с углами < > 🎞️")
        assert page.evaluate("focusNote.html.includes('Original document')")
        q("#nfBack").click()
        expect(q("#noteFocus")).to_be_hidden()
        q("#add").click()
        expect(mode).to_have_value("presentation")
        expect(q("#fnsPresentation")).to_be_visible()
        assert page.evaluate("focusNote.exportFormat==='pdf'&&focusNote.tpl==='paper'&&focusNote.paperLines===false")
        q("#nfBack").click()
        page.evaluate("flushDb()")
        assert page.evaluate("qaWorkspace.boards[0].notes[0].slides[0].title==='Слайд один'")
        assert page.evaluate("qaWorkspace.boards[0].notes[0].html.includes('Original document')")
        assert page.evaluate("""() => {
            const rich=makeWorkspace();
            const decoded=browserBoards(rich,transferVersion(rich));
            let refused=false;
            try{transferVersion({...rich,version:2})}catch(_){refused=true;}
            return refused&&rich.version===3&&
              JSON.stringify(decoded.days)===JSON.stringify(rich.days)&&
              decoded.settings.defaultEditorMode==='presentation'&&
              decoded.boards[0].notes[0].slides[0].title==='Слайд один';
        }""")
        page.evaluate("exportBoard()")
        page.wait_for_function("() => qaRequests.some(q=>q.cmd==='export')")
        assert page.evaluate("""() => {
            const payload=qaRequests.find(q=>q.cmd==='export').data.content;
            return payload.format==='fns-board'&&payload.version===2&&!transferVersion(payload)&&
              browserBoards(payload,false).boards[0].notes[0].slides.length===1;
        }""")
        assert not errors and not blocked,(errors,blocked)
        print(f"PASS {host} {dims}: future-only defaults; intact document/slides; rich single/full round trips, reloadable settings and days")
    finally:
        page.context.close()


if __name__=="__main__":
    html=(Path(__file__).resolve().parents[2]/"assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get("CHROMIUM")) as browser:
            run(browser,html,"windows",(561,575))
            run(browser,html,"android",(390,840))
