"""Verify the shipped touch editor in Chromium, not a physical IME or device.

Set CHROMIUM to a known headless build, then python3 tests/ui/mobile_editor.py.
"""
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from mobile_renderer import HOME, STATE, PIXEL


def main():
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_bytes()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),args=["--disable-gpu"])
        p = browser.new_page(viewport={"width":360,"height":740},is_mobile=True,has_touch=True)
        p.set_default_timeout(3700)
        errors, requests = [], []
        p.on("pageerror", lambda exc: errors.append(str(exc)))
        p.on("console", lambda m: errors.append(m.text) if m.type=="error" else None)

        def offline(route):
            if route.request.url == HOME:
                route.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
            else:
                requests.append(route.request.url)
                route.abort()

        p.route("**/*",offline)
        p.add_init_script(STATE)
        p.goto(HOME)
        p.wait_for_function("() => started && !document.body.inert")
        # Use the same board actions even when a phone shell changes their placement.
        p.evaluate("() => document.getElementById('newBoard').click()")
        p.wait_for_function("()=>state.id && !transitioning")
        p.evaluate("() => document.getElementById('add').click()")
        l = p.locator
        editor = l("#nfEditor")
        expect(editor).to_be_focused()
        expect(l("#nfDock button:visible")).to_have_count(4)
        expect(l("#nfTools")).to_be_hidden()
        expect(l("#nfTplPanel")).to_be_hidden()
        editor.fill("Заказ от 07.05.26, дедлайн 08.05.26")
        expect(l("#planner-launch-nfTop")).to_have_class(re.compile(r"\bhas-dates\b"))
        editor.evaluate("""e=>{
            const r=document.createRange(), s=getSelection();
            r.setStart(e.firstChild,0);r.setEnd(e.firstChild,5);
            s.removeAllRanges();s.addRange(r);
        }""")
        p.tap('#nfDock [data-group=text]')
        assert p.evaluate("getSelection().toString()") == "Заказ"
        l("#nfTools .nf-grp:visible .nfb").first.tap()
        assert editor.evaluate('e=>e.querySelector("b,strong")?.textContent') == 'Заказ'
        # Dialog back takes precedence; tool back keeps the note open.
        p.tap('#fnsDocNote')
        expect(l('#fnsDocExport')).to_be_visible()
        assert p.evaluate("window.__fnsBackNative()")
        expect(l('#fnsDocExport')).to_be_hidden()
        expect(l('#nfFold')).to_be_visible()
        assert p.evaluate("window.__fnsBackNative()")
        expect(l('#noteFocus')).to_be_visible()
        p.tap('#planner-launch-nfTop')
        expect(l('#fnsPlannerDialog')).to_be_visible()
        assert p.evaluate("window.__fnsBackNative()")
        expect(l('#fnsPlannerDialog')).to_be_hidden()
        p.tap('#nfDock [data-group=paper]')
        l("#nfTplGrid button").nth(1).tap()
        assert p.evaluate("focusNote.tpl")=="paper"
        p.tap("#nfLinesChk")
        assert p.evaluate("focusNote.paperLines") is False
        p.tap("#nfFold")
        editor.press('Control+End')
        p.tap('#nfDock [data-group=insert]')
        with p.expect_file_chooser() as picker:
            l("#nfTools [data-fns-icon=photo]").tap()
        picker.value.set_files({"name":"pixel.png","mimeType":"image/png","buffer":PIXEL})
        expect(l('#nfEditor img')).to_have_count(1)
        p.tap('#nfFold')
        p.tap('#nfDock [data-group=style]')
        assert l("#nfTools .nf-grp:visible .nfb").evaluate_all(
            "nodes=>nodes.map(n=>n.dataset.fnsIcon)") == ["marker","bullets","numbered"]
        editor.press("Control+End")
        p.keyboard.insert_text("👩🏽‍💻")
        expect(editor).to_contain_text("👩🏽‍💻")
        p.keyboard.press("Escape")
        expect(l("#nfFold")).to_be_hidden()
        # Simulate the reduced viewport delivered by native adjustResize / IME insets.
        editor.press("Control+End")
        p.keyboard.insert_text("Рабочая запись. "*70+"Финал")
        p.keyboard.press("End")
        for width,height in [(320,325),(412,823),(844,205),(360,290)]:
            p.set_viewport_size({"width":width,"height":height})
            p.wait_for_function("""() => {
              const box=document.getElementById('nfScroll').getBoundingClientRect();
              const r=getSelection().getRangeAt(0).getBoundingClientRect();
              const dock=document.getElementById('nfDock').getBoundingClientRect();
              return box.height>=80 && r.height>0 && r.top>=box.top-1 && r.bottom<=box.bottom+1 &&
                     dock.top>=box.bottom-1 && dock.bottom<=innerHeight+1;
            }""",timeout=3000)
            assert l("#nfScroll").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
            assert l("#nfDock button:visible").evaluate_all(
                "els=>els.every(e=>e.clientHeight>=44 && e.clientWidth>=44)")
        p.set_viewport_size({"width":360,"height":740})
        for _ in range(15):
            p.keyboard.press("Enter")
        p.set_viewport_size({"width":360,"height":235})
        p.wait_for_function("""() => {
            const box=document.getElementById('nfScroll').getBoundingClientRect();
            const r=getSelection().getRangeAt(0);
            const caret=r.startContainer.nodeType===1 ? r.startContainer.getBoundingClientRect() : r.getBoundingClientRect();
            return caret.height>0 && caret.bottom<=box.bottom+1 && caret.top>=box.top-1;
        }""",timeout=3000)
        p.tap('#nfBack')
        expect(l('#noteFocus')).to_be_hidden()
        p.wait_for_function("()=>persisted===revision")
        saved=p.evaluate("window.qaSnapshot.boards[0].notes[0]")
        assert saved["tpl"]=="paper" and saved["paperLines"] is False
        assert "Финал" in saved["html"] and "<img" in saved["html"]
        assert "👩🏽‍💻" in saved["html"]
        p.evaluate("()=>openNoteFocus(state.notes[0],true)")
        expect(editor).not_to_be_focused()
        assert p.evaluate("document.getElementById('nfScroll').scrollTop") == 0
        expect(editor).to_contain_text("Финал")
        p.set_viewport_size({"width":360,"height":740})
        p.wait_for_timeout(80)
        p.touchscreen.tap(65,118)
        expect(editor).to_be_focused()
        assert not errors,errors
        assert not requests,requests
        print("PASS: touch selection, toolbar, nested Back, photo, deadlines, export, IME resize, save + reopen")
        browser.close()


if __name__=="__main__":
    main()

