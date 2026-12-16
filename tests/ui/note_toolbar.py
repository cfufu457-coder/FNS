"""Desktop note toolbar, preserved commands and selection in shipped FNS.

CHROMIUM=/path/to/chrome python3 tests/ui/note_toolbar.py [rendered-index.html]
Platform transport is mocked. No network, native dialog or real profile.
"""
import base64
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from studio import mount


PRIMARY = ["bold", "italic", "underline", "h1", "marker", "todo", "bullets", "paste"]
TEXT = ["bold", "italic", "underline", "strike", "h1", "h2", "align-left", "align-center",
        "align-right", "larger", "smaller", "ink"]
INSERT = ["todo", "calendar", "photo", "paste", "diary", "divider", "quote", "edit"]
STYLE = ["marker", "bullets", "numbered"]
PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


def select_word(editor, word):
    editor.focus()
    editor.evaluate("""(e, word) => {
        const walk=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
        let text;
        while ((text=walk.nextNode())) {
            const start=text.data.indexOf(word);
            if(start<0)continue;
            const r=document.createRange();
            r.setStart(text,start);r.setEnd(text,start+word.length);
            const s=getSelection();s.removeAllRanges();s.addRange(r);
            return;
        }
        throw new Error('test word not found');
    }""", word)


def icons(locator):
    return locator.evaluate_all("nodes => nodes.map(n=>n.dataset.fnsIcon)")


def start_editing(page, android=False):
    v=page.locator
    if android:
        v(".bopen").first.tap()
    else:
        v(".bopen").first.click()
    expect(v("#wrap")).to_be_visible()
    # Make the original note visible without depending on its saved pan/zoom.
    page.evaluate("openNoteFocus(state.notes[0],true)")
    expect(v("#noteFocus")).to_be_visible()
    return v("#nfEditor")


def desktop(browser, html, host, dims, reduced):
    page, errors, blocked=mount(browser,dims,host,html)
    v=page.locator
    k=page.keyboard
    try:
        page.emulate_media(reduced_motion=reduced)
        editor=start_editing(page)
        expect(editor).to_be_focused()
        tools=v("#nfTools")
        primary=v("#nfPrimaryTools")
        more=v("#nfMoreTools")
        pop=v("#nfToolOverflow")
        expect(more).to_have_attribute("aria-controls","nfToolOverflow")
        expect(more).to_have_attribute("aria-expanded","false")
        expect(pop).to_be_hidden()
        assert icons(primary.locator(".nfb:not(#nfMoreTools)")) == PRIMARY
        assert sorted(icons(tools.locator(".nfb:not(#nfMoreTools)"))) == sorted(TEXT+INSERT+STYLE)
        assert sorted(icons(pop.locator(".nfb"))) == sorted(set(TEXT+INSERT+STYLE)-set(PRIMARY))
        expect(pop.locator(".nf-overflow-group")).to_have_count(2)
        drawing=pop.get_by_role("button", name="Рисунок", exact=True, include_hidden=True)
        expect(drawing).to_have_count(1)
        expect(drawing).to_have_attribute("data-fns-icon", "edit")
        expect(drawing).to_be_hidden()

        def tool(icon):
            return tools.locator(f".nfb[data-fns-icon={icon}]")

        editor.fill("Альфа Бета Гамма")
        select_word(editor,"Бета")
        expect(tool("underline")).to_be_visible()
        tool("underline").click()
        expect(editor.locator("u")).to_have_text("Бета")
        expect(editor).to_be_focused()

        # Opening by pointer and escaping without activation retains the selection.
        select_word(editor,"Гамма")
        more.click()
        expect(more).to_have_attribute("aria-expanded","true")
        expect(pop).to_be_visible()
        assert page.evaluate("getSelection().toString()") == "Гамма"
        k.press("Escape")
        expect(pop).to_be_hidden()
        expect(v("#noteFocus")).to_be_visible()
        expect(editor).to_be_focused()
        assert page.evaluate("getSelection().toString()") == "Гамма"

        # From keyboard the first available command gets focus and can format
        # only the saved selection, not the whole paragraph or previous word.
        select_word(editor,"Альфа")
        more.press("Enter")
        expect(pop).to_be_visible()
        expect(pop.locator(".nfb").first).to_be_focused()
        expect(tool("strike")).to_be_focused()
        # Emulate engines that clear the live Range when focus leaves the editor.
        page.evaluate("getSelection().removeAllRanges()")
        k.press("Space")
        expect(pop).to_be_hidden()
        expect(editor).to_be_focused()
        expect(editor.locator("strike,s,del")).to_have_text("Альфа")
        expect(editor.locator("u")).to_have_text("Бета")
        assert editor.inner_text() == "Альфа Бета Гамма"

        more.press("Space")
        expect(pop.locator(".nfb").first).to_be_focused()
        k.press("Tab")
        assert pop.evaluate("e=>e.contains(document.activeElement)")
        k.press("Escape")
        expect(pop).to_be_hidden()
        expect(more).to_be_focused()
        expect(v("#noteFocus")).to_be_visible()

        select_word(editor,"Бета")
        marker=tool("marker")
        expect(marker).to_have_attribute("aria-pressed","false")
        marker.click()
        expect(marker).to_have_attribute("aria-pressed","true")
        marker.click()
        expect(marker).to_have_attribute("aria-pressed","false")
        expect(editor.locator("u")).to_have_text("Бета")

        # Hidden and visible insertion commands use the live caret.
        editor.press("Control+End")
        more.click()
        tool("calendar").click()
        expect(pop).to_be_hidden()
        expect(editor).to_contain_text("16 декабря 2026")
        editor.press("Control+End")
        tool("todo").click()
        expect(editor.locator(".todo-chk")).to_have_count(1)
        editor.locator(".todo-chk").click()
        expect(editor.locator(".todo-line.done")).to_have_count(1)
        editor.press("Control+End")
        more.click()
        tool("diary").click()
        expect(pop).to_be_hidden()
        assert editor.inner_text().count("16 декабря 2026") == 2
        expect(editor.locator(".mood")).to_have_count(0)
        editor.press("Control+End")
        k.insert_text(" 👩🏽‍💻 ❤️")
        expect(editor).to_contain_text("👩🏽‍💻 ❤️")
        editor.press("Control+End")
        # No real clipboard permission or external content is needed.
        page.evaluate("""file => {
            const bytes=Uint8Array.from(atob(file),x=>x.charCodeAt(0));
            Object.defineProperty(navigator,'clipboard',{value:{read:async()=>[
                {types:['image/png'],getType:async()=>new Blob([bytes],{type:'image/png'})}
            ]}});
        }""",base64.b64encode(PIXEL).decode())
        tool("paste").click()
        expect(editor.locator(".doc-img img")).to_have_count(1)
        editor.press("Control+End")
        more.click()
        with page.expect_file_chooser() as picker:
            tool("photo").click()
        picker.value.set_files({"name":"pixel.png","mimeType":"image/png","buffer":PIXEL})
        expect(editor.locator(".doc-img img")).to_have_count(2)
        page.wait_for_function("[...document.querySelectorAll('#nfEditor img')].every(im=>im.naturalWidth>0)")

        # Paper and More are mutually exclusive even in a narrow split. The
        # edge cannot cover keyboard-opened commands; explicit Paper still works.
        more.press("Enter")
        expect(pop).to_be_visible()
        page.mouse.move(2,min(280,dims[1]-30))
        expect(v("#nfTplPanel")).to_be_hidden()
        v("#atlasPaperToggle").click()
        expect(pop).to_be_hidden()
        expect(v("#nfTplPanel")).to_be_visible()
        more.press("Enter")
        expect(v("#nfTplPanel")).to_be_hidden()
        expect(pop).to_be_visible()
        k.press("Escape")
        expect(more).to_be_focused()

        # Drawing is reached from the actual disclosure, not its global API.
        more.press("Enter")
        expect(drawing).to_be_visible()
        drawing.press("Enter")
        expect(v("#fnsNoteDrawCanvas")).to_be_focused()
        expect(pop).to_be_hidden()
        k.press("Escape")
        expect(v("#fnsNoteDrawDialog")).to_be_hidden()
        expect(more).to_be_focused()
        expect(v("#noteFocus")).to_be_visible()

        # A nested picker owns Escape; it does not close the note or steal the
        # following editor toggle lifecycle.
        select_word(editor,"Гамма")
        more.click()
        tool("ink").click()
        expect(v("#cpick")).to_be_visible()
        expect(pop).to_be_hidden()
        k.press("Escape")
        expect(v("#cpick")).to_be_hidden()
        expect(v("#noteFocus")).to_be_visible()

        page.evaluate("flushDb()")
        save=page.evaluate("qaWorkspace.boards[0].notes[0]")
        assert "Альфа" in save["text"] and "Бета" in save["text"] and "Гамма" in save["text"]
        assert "data:image/" in save["html"] and "todo-line done" in save["html"]
        assert "👩🏽‍💻 ❤️" in save["html"]
        k.press("Escape")
        expect(v("#noteFocus")).to_be_hidden()
        assert not errors and not blocked,(errors,blocked)
        print(f"PASS {host} {dims}: full inventory, selection, keyboard/Escape, marker, five inserts/picker and saved note")
    finally:
        page.context.close()


def mobile(browser,html):
    page,errors,blocked=mount(browser,(390,844),"android",html,touch=True)
    v=page.locator
    try:
        editor=start_editing(page,True)
        expect(v("#nfDock button:visible")).to_have_count(4)
        expect(v("#nfPrimaryTools, #nfMoreTools, #nfToolOverflow")).to_have_count(0)
        expect(v("#nfTools .nf-grp")).to_have_count(3)
        assert sorted(icons(v("#nfTools .nfb"))) == sorted(TEXT+INSERT+STYLE)
        assert icons(v("#nfTools .nf-grp").nth(2).locator(".nfb")) == STYLE
        v("#nfDock [data-group=insert]").tap()
        drawing=v("#nfTools .nf-grp:visible").get_by_role("button", name="Рисунок", exact=True)
        expect(drawing).to_have_attribute("data-fns-icon", "edit")
        drawing.tap()
        expect(v("#fnsNoteDrawDialog")).to_be_visible()
        assert page.evaluate("window.__fnsBackNative()")
        expect(v("#fnsNoteDrawDialog")).to_be_hidden()
        expect(v("#noteFocus")).to_be_visible()
        v("#nfTools [data-fns-icon=calendar]").tap()
        expect(editor).to_contain_text("16 декабря 2026")
        assert page.evaluate("window.__fnsBackNative()")
        expect(v("#nfDock button:visible")).to_have_count(4)
        expect(v("#noteFocus")).to_be_visible()
        assert not errors and not blocked,(errors,blocked)
        print("PASS Android: existing four tabs, touch Date and Back")
    finally:
        page.context.close()


if __name__=="__main__":
    default=Path(__file__).resolve().parents[2]/"assets/index.html"
    html=Path(sys.argv[1] if len(sys.argv)>1 else default).read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM")) as browser:
            desktop(browser,html,"windows",(1280,800),"reduce")
            desktop(browser,html,"linux",(561,600),"no-preference")
            mobile(browser,html)
