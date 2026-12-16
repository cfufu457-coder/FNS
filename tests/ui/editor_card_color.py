"""Card color can be edited within both note modes without closing the editor."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from studio import mount


def run(browser, source, kind, size):
    mobile=kind=="android"
    page, errors, blocked=mount(browser,size,kind,source,touch=mobile)
    q=page.locator
    hit=lambda el:el.tap() if mobile else el.click()
    try:
        page.evaluate("enterBoard(db.boards[0])")
        dialog=q("#fnsCardColorDialog")
        if not mobile:
            canvas_color=q("#board .note .head .note-card-color").first
            canvas_color.click()
            expect(dialog).to_be_visible()
            page.keyboard.press("Escape")
            expect(dialog).to_be_hidden()
            expect(canvas_color).to_be_focused()
        page.evaluate("openNoteFocus(state.notes[0],true)")
        note=q("#noteFocus")
        expect(note).to_be_visible()
        original=page.evaluate("focusNote.html")
        paper=q("#nfTplPanel")
        button=q("#fnsNoteCardColorEditor")
        expect(note.locator("#fnsNoteCardColorEditor")).to_have_count(1)
        if mobile:
            q("#nfDock [data-group=paper]").tap()
        else:
            q("#atlasPaperToggle").press("Enter")
        expect(paper).to_be_visible()
        expect(button).to_have_accessible_name("Цвет карточки")
        expect(paper.locator("#fnsNoteCardColorEditor")).to_be_in_viewport()
        hit(button)
        expect(dialog).to_be_visible()
        page.wait_for_timeout(230)
        # The pending hover-close timer may not bury the original focus target.
        expect(paper).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        expect(note).to_be_visible()
        expect(button).to_be_focused()
        expect(paper).to_be_visible()
        assert page.evaluate("focusNote.html") == original
        background=q("#nfPaper").evaluate("e => getComputedStyle(e).backgroundImage")

        hit(button)
        hit(dialog.locator('button[data-hex="#4dbbff"]'))
        expect(dialog).to_be_hidden()
        expect(button).to_be_focused()
        assert page.evaluate("focusNote.cardColor")== "#4dbbff"
        assert q("#nfPaper").evaluate("e => getComputedStyle(e).backgroundImage")==background
        page.evaluate("flushDb()")
        assert page.evaluate("qaWorkspace.boards[0].notes[0].cardColor")=="#4dbbff"

        q("#fnsNoteEditorMode").select_option("presentation")
        expect(q("#fnsPresentation")).to_be_visible()
        expect(q("#nfTop #fnsNoteCardColorEditor")).to_be_visible()
        assert q("#nfTop #fnsNoteCardColorEditor").evaluate("""e => {
          const r=e.getBoundingClientRect();return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#fnsNoteCardColorEditor');
        }""")
        hit(button)
        expect(dialog).to_be_visible()
        if mobile:
            assert page.evaluate("window.__fnsBackNative()")
        else:
            page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        expect(q("#fnsPresentation")).to_be_visible()
        expect(button).to_be_focused()
        hit(button)
        hit(q("#fnsCardColorReset"))
        expect(dialog).to_be_hidden()
        q("#fnsNoteEditorMode").select_option("document")
        expect(note).to_be_visible()
        assert page.evaluate("focusNote.html") == original
        page.evaluate("flushDb()")
        assert page.evaluate("qaWorkspace.boards[0].notes[0].cardColor") is None
        assert not errors and not blocked,(errors,blocked)
        print(f"PASS {kind} {size}: canvas, Paper and Presentation color, Escape/Back, original focus and document saved",flush=True)
    finally:
        page.context.close()


if __name__=="__main__":
    html=(Path(__file__).resolve().parents[2]/"assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get("CHROMIUM")) as browser:
            for host,dims in [("windows",(561,430)),("windows",(1280,800)),("linux",(900,600)),("android",(390,840)),("android",(800,390))]:
                run(browser,html,host,dims)
