"""Regression and unretouched screenshots of the Android renderer.

Generate it with tools/render_ui.py --android --output /tmp/fns-pocket.html.
Then run this test with --html /tmp/fns-pocket.html [--screenshots /tmp/fns-shots].
Uses Chromium touch emulation with a mock native transport. Native browser UI,
actual Android WebView system bars, and opening a real IME are not exercised.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

HOME = "https://localhost/index.html"
SIZES = ((320, 680), (360, 780), (393, 852), (740, 360))
TS = 1797498000000
FIXTURE = {
    "boards": [{
        "id": "forge", "name": "Vibe Forge", "x": 20, "y": 45,
        "notes": [
            {"id": "plan", "html": "<b>План на неделю</b><br>Собрать идеи, проверить сборку и выложить обновление.", "x": 7780, "y": 7880, "w": 250, "updated": TS, "created": TS, "tpl": "purple"},
            {"id": "draft", "html": "<b>Черновик поста</b><br>Что показать в следующем ролике.", "x": 8150, "y": 8020, "w": 250, "updated": TS - 1000, "created": TS - 1000, "tpl": "purple"},
            {"id": "links", "html": "<b>Материалы</b><br>Вдохновение для оформления.", "x": 8310, "y": 8410, "w": 220, "updated": TS - 2000, "created": TS - 2000, "tpl": "purple"},
        ], "links": [["plan", "draft"], ["draft", "links"]], "updated": TS, "created": TS,
    }, {
        "id": "archive", "name": "Личный архив", "x": 280, "y": 360,
        "notes": [], "links": [], "updated": TS - 5000, "created": TS - 5000,
    }],
    "boardLinks": [["forge", "archive"]],
    "settings": {"lang": "ru", "transition": False, "askTrain": False, "cutsceneOn": False,
                 "cfufixEnabled": False, "cfufixSpeech": False, "cfufixTourDone": True},
}
EDIT = "План на неделю: проверить сборку на телефоне."


def open_fixture(context, html, android=True, fixture=FIXTURE):
    page = context.new_page()
    page.set_default_timeout(4500)
    errors, unexpected = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        if route.request.url == HOME:
            route.fulfill(status=200, content_type="text/html; charset=utf-8", body=html)
        else:
            unexpected.append(route.request.url)
            route.abort()

    page.route("**/*", serve)
    target = "window.__fnsAndroid" if android else "(window.chrome ||= {}).webview"
    page.add_init_script(
        f"""(() => {{
            window.qaPackets = [];
            window.qaState = {json.dumps(fixture, ensure_ascii=False)};
            {target} = {{postMessage(raw) {{
                const packet = JSON.parse(raw);
                qaPackets.push(packet);
                let out = null;
                if (packet.cmd === 'load') out = qaState;
                if (packet.cmd === 'save') qaState = packet.data;
                if (packet.cmd === 'syncReminders') out = {{available:true, exact:false}};
                if (packet.cmd === 'getAutostart') out = {{supported:false, enabled:false}};
                queueMicrotask(() => window.__fnsReply(packet.id, true, out));
            }}}};
        }})();"""
    )
    page.goto(HOME)
    page.wait_for_function("() => typeof started !== 'undefined' && started && !document.body.inert")
    return page, errors, unexpected


def tap(page, selector):
    page.locator(selector).tap()


def back(page):
    assert page.evaluate("window.__fnsBackNative()") is True


def fits(page, selector, min_target=0):
    """Check target bounds, not unrelated hidden spatial canvas contents."""
    view = page.evaluate("({w:innerWidth,h:innerHeight})")
    target = page.locator(selector)
    expect(target).to_be_visible()
    rect = target.bounding_box()
    assert rect is not None, selector
    assert rect["x"] >= -1 and rect["y"] >= -1, (selector, rect, view)
    assert rect["x"] + rect["width"] <= view["w"] + 1 and rect["y"] + rect["height"] <= view["h"] + 1, (selector, rect, view)
    assert min(rect["width"], rect["height"]) >= min_target, (selector, rect, min_target)


def no_document_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), page.viewport_size


def screenshot(page, path):
    page.evaluate("document.fonts.ready")
    page.screenshot(path=str(path), animations="disabled", caret="hide")


def test_phone(browser, html, size, screenshots):
    width, height = size
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=True,
                              is_mobile=True, locale="ru-RU", timezone_id="Asia/Novosibirsk",
                              device_scale_factor=2 if screenshots and width == 393 else 1,
                              service_workers="block")
    try:
        page, errors, unexpected = open_fixture(ctx, html)
        v = page.locator
        expect(v("body")).to_have_class(re.compile(r"\bfns-pocket\b"))
        assert page.evaluate("window.fnsWin.platform") == "android"
        assert page.evaluate("matchMedia('(pointer:coarse)').matches")
        enabled = screenshots is not None and width == 393

        def shot(name):
            if enabled:
                screenshot(page, screenshots / f"FNS-Android-{name}.png")

        expect(v("#hub")).to_be_visible()
        expect(v(".bcard")).to_have_count(2)
        no_document_overflow(page)
        fits(page, "#fmBoards", 36)
        fits(page, "#fmNotes", 36)
        shot("1-home")
        # Confirm filter changes results without changing native storage.
        v("#fmFilterInput").fill("Личный")
        expect(v(".bcard:visible")).to_have_count(1)
        expect(v(".bcard:visible")).to_contain_text("Личный архив")
        v("#fmFilterInput").fill("")
        expect(v(".bcard:visible")).to_have_count(2)
        v("#fmFilterInput").blur()

        v(".bcard").filter(has_text="Vibe Forge").locator(".bopen").tap()
        expect(v("#hub")).to_be_hidden()
        # The same cards/links back both the phone list and the spatial board.
        board_list_roundtrip(page, shot)
        no_document_overflow(page)

        tap(page, "#home")
        expect(v("#hub")).to_be_visible()
        tap(page, "#fmNotes")
        expect(v("#fnsNotes")).to_be_visible()
        v("#fnsNoteSearch").fill("Черновик")
        expect(v(".fns-note-preview")).to_have_count(1)
        expect(v(".fns-note-preview")).to_contain_text("Черновик поста")
        back(page)
        expect(v("#fnsNotes")).to_be_hidden()
        expect(v("#hub")).to_be_visible()
        tap(page, "#fmToday")
        expect(v("#fnsDailyDialog")).to_be_visible()
        back(page)
        expect(v("#fnsDailyDialog")).to_be_hidden()

        tap(page, "#navToggle")
        expect(v("#navPanel")).to_be_visible()
        tap(page, "#navCalendar")
        fits(page, "#fnsPlannerDialog")
        back(page)
        expect(v("#fnsPlannerDialog")).to_be_hidden()
        if not v("#navPanel").is_visible():
            tap(page, "#navToggle")
        tap(page, "#navSettings")
        fits(page, "#themePanel")
        fits(page, "#fnsPhoneSettingsClose", 34)
        no_document_overflow(page)
        shot("4-settings")
        tap(page, "#fnsPhoneSettingsClose")
        expect(v("#themePanel")).to_be_hidden()
        # Assert browser activation uses only the native command, never a URL,
        # note contents, or an external request by the workspace renderer.
        if v("#fmBrowser").is_visible():
            tap(page, "#fmBrowser")
        else:
            if not v("#navPanel").is_visible():
                tap(page, "#navToggle")
            tap(page, "#fnsOpenBrowser")
        calls = page.evaluate("qaPackets.filter(p => p.cmd === 'openBrowser')")
        assert len(calls) == 1 and set(calls[0]) == {"id", "cmd"}, calls
        assert not errors, errors
        assert not unexpected, unexpected
        print(f"PASS Android {width}×{height}: hub, boards, notes, Today/calendar, settings, browser transport")
    finally:
        ctx.close()


def board_list_roundtrip(page, shot):
    v = page.locator
    expect(v("#pocketList")).to_have_attribute("aria-pressed", "true")
    expect(v("#pocketNoteList")).to_be_visible()
    expect(v(".pocket-note-row")).to_have_count(3)
    fits(page, "#pocketList", 36)
    fits(page, "#pocketCanvas", 36)
    fits(page, "#pocketAdd", 36)
    # Spatial mode must remain reachable without changing board data.
    tap(page, "#pocketCanvas")
    expect(v("#pocketCanvas")).to_have_attribute("aria-pressed", "true")
    expect(v("#pocketNoteList")).to_be_hidden()
    expect(v("#wrap")).to_be_visible()
    expect(v(".note")).to_have_count(3)
    assert page.evaluate("state.links.length") == 2
    tap(page, "#pocketList")
    expect(v("#pocketNoteList")).to_be_visible()
    shot("2-board")
    tap(page, "#fmSearch")
    v("#search").fill("Черновик")
    expect(v(".pocket-note-row")).to_have_count(1)
    expect(v(".pocket-note-row")).to_contain_text("Черновик поста")
    v("#search").fill("несуществующий результат")
    expect(v("#pocketNoteStatus")).to_be_visible()
    expect(v(".pocket-note-row")).to_have_count(0)
    tap(page, "#fmSearch")
    expect(v(".pocket-note-row")).to_have_count(3)
    row = v('.pocket-note-row[data-note-id="plan"]')
    row.tap()
    expect(v("#noteFocus")).to_be_visible()
    expect(v("#nfEditor")).to_contain_text("План на неделю")
    for target in ("#nfBack", "#fnsNoteEditorMode", "#planner-launch-nfTop", "#fnsDocNote",
                   "#fnsCfufixHelpNote", "#fnsNoteTransferExport"):
        fits(page, target, 44)
        control = v(target)
        if control.evaluate("el => el.tagName === 'BUTTON'"):
            assert control.evaluate(
                "el => getComputedStyle(el, '::before').maskImage.startsWith('url(')"
            ), target
    fits(page, "#nfDock")
    shot("3-note")
    # Emulate reduced available viewport after keyboard opens, then type.
    # This is viewport pressure, not an actual Android keyboard test.
    original = page.viewport_size.copy()
    if original["width"] == 360:
        v("#nfEditor").focus()
        page.set_viewport_size({"width": 360, "height": 285})
        expect(v("#noteFocus")).to_have_class(re.compile(r"\bnf-short\b"))
        fits(page, "#nfBack", 36)
        fits(page, "#nfDock")
        assert v("#nfScroll").bounding_box()["height"] > 60
        no_document_overflow(page)
    v("#nfEditor").fill(EDIT)
    if original["width"] == 360:
        page.set_viewport_size(original)
    tap(page, "#nfBack")
    expect(v("#noteFocus")).to_be_hidden()
    expect(row).to_contain_text(EDIT)
    expect(v("#pocketList")).to_have_attribute("aria-pressed", "true")
    # Verify a native save contains the same note identity and original links.
    page.wait_for_function("""() => qaPackets.some(p => p.cmd === 'save' &&
        p.data.boards?.some(b => b.id === 'forge' && b.notes.length === 3 &&
            b.links.length === 2 && b.notes.some(n => n.id === 'plan' &&
            n.html?.includes('проверить сборку на телефоне'))))""")



def test_workspaces(browser, html, size, screenshots):
    w, h = size
    ctx = browser.new_context(viewport={"width": w, "height": h}, is_mobile=True,
                              has_touch=True, locale="ru-RU", device_scale_factor=2 if screenshots else 1,
                              service_workers="block")
    try:
        page, errors, unexpected = open_fixture(ctx, html)
        v = page.locator
        v('.bcard[data-id="forge"] .bopen').tap()
        tap(page, '.pocket-note-row[data-note-id="plan"]')
        tap(page, '#nfDock [data-group=insert]')
        tap(page, '#nfTools .nf-grp:not([hidden]) [data-fns-icon=edit]')
        dialog = v("#fnsNoteDrawDialog")
        fits(page, "#fnsNoteDrawDialog")
        bounds = dialog.bounding_box()
        assert bounds["width"] >= w - 1 and bounds["height"] >= h - 1, bounds
        fits(page, "#fnsNoteDrawClose", 40)
        assert dialog.evaluate("d => d.scrollWidth <= d.clientWidth + 1")
        canvas = v("#fnsNoteDrawCanvas")
        expect(canvas).to_be_visible()
        canvas.scroll_into_view_if_needed()
        box = canvas.bounding_box()
        assert min(box["width"], box["height"]) >= 100, box
        cdp = ctx.new_cdp_session(page)
        points = [(0.23,0.55),(0.37,0.72),(0.73,0.32)]
        for i, (x, y) in enumerate(points):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove" if i else "touchStart",
                     "touchPoints": [{"x": box["x"]+x*box["width"], "y": box["y"]+y*box["height"]}]})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()
        expect(v("#fnsNoteDrawInsert")).to_be_enabled()
        if screenshots:
            screenshot(page, screenshots / "FNS-Android-5-drawing.png")
        back(page)
        expect(dialog).to_be_hidden()
        expect(v("#noteFocus")).to_be_visible()

        v("#fnsNoteEditorMode").select_option("presentation")
        fits(page, "#fnsPresentation")
        title = v("#fnsSlideTitle")
        title.fill("Планы Vibe Forge")
        v("#fnsSlideBody").fill("Проверить сборку\nСобрать отзывы\nПодготовить публикацию")
        tap(page, "#fnsSlideAdd")
        title.fill("Следующие задачи")
        expect(v("#fnsSlideList .ps-slide-title")).to_have_text(["Планы Vibe Forge", "Следующие задачи"])
        v("#fnsSlideList button").first.tap()
        expect(title).to_have_value("Планы Vibe Forge")
        no_document_overflow(page)
        if screenshots:
            screenshot(page, screenshots / "FNS-Android-6-slides.png")
        tap(page, "#fnsSlideShow")
        expect(v("#fnsSlideShowTitle")).to_have_text("Планы Vibe Forge")
        fits(page, "#fnsSlideShowDialog")
        back(page)
        expect(v("#fnsSlideShowDialog")).to_be_hidden()
        expect(v("#fnsPresentation")).to_be_visible()
        v("#fnsNoteEditorMode").select_option("document")
        expect(v("#nfEditor")).to_contain_text("Собрать идеи, проверить сборку")
        assert not errors and not unexpected, (errors, unexpected)
        print(f"PASS Android {w}×{h}: fullscreen drawing/stroke/Back and slides/layout/show/restored document")
    finally:
        ctx.close()


def test_large_board(browser, html):
    # The phone list pages large boards and search still finds later results.
    fixture = json.loads(json.dumps(FIXTURE))
    fixture["boards"][0]["notes"] += [
        {"id": f"extra-{i}", "html": f"Материал номер {i}", "x": 8200 + i % 8 * 150,
         "y": 8200 + i // 8 * 100, "w": 220, "tpl": "purple", "updated": TS, "created": TS}
        for i in range(120)
    ]
    ctx = browser.new_context(viewport={"width": 393, "height": 852}, is_mobile=True,
                              has_touch=True, locale="ru-RU", service_workers="block")
    try:
        page, errors, unexpected = open_fixture(ctx, html, fixture=fixture)
        v = page.locator
        v('.bcard[data-id="forge"] .bopen').tap()
        expect(v(".pocket-note-row")).to_have_count(60)
        tap(page, "#pocketBoardMore")
        expect(v(".pocket-note-row")).to_have_count(120)
        tap(page, "#fmSearch")
        v("#search").fill("номер 119")
        expect(v(".pocket-note-row")).to_have_count(1)
        expect(v('.pocket-note-row[data-note-id="extra-119"]')).to_be_visible()
        tap(page, "#home")
        v('.bcard[data-id="archive"] .bopen').tap()
        expect(v(".pocket-note-row")).to_have_count(0)
        expect(v("#pocketEmptyAdd")).to_be_visible()
        tap(page, "#pocketEmptyAdd")
        expect(v("#nfEditor")).to_be_editable()
        v("#nfEditor").fill("Первая карточка")
        tap(page, "#nfBack")
        expect(v(".pocket-note-row")).to_have_count(1)
        expect(v(".pocket-note-row")).to_contain_text("Первая карточка")
        assert not errors and not unexpected, (errors, unexpected)
        print("PASS Android: 123-note pagination, search across unloaded rows, empty board creation")
    finally:
        ctx.close()


def test_desktop(browser, html):
    ctx = browser.new_context(viewport={"width": 1200, "height": 800}, service_workers="block")
    try:
        page, errors, unexpected = open_fixture(ctx, html, android=False)
        assert page.evaluate("window.fnsWin.platform") == "windows"
        expect(page.locator("body")).not_to_have_class(re.compile(r"\bfns-pocket\b"))
        expect(page.locator("#fmBoards")).to_have_count(0)
        expect(page.locator("#hub")).to_be_visible()
        assert not errors and not unexpected, (errors, unexpected)
        print("PASS Windows transport: Android class and phone navigation absent")
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", required=True, type=Path)
    parser.add_argument("--screenshots", type=Path, help="directory for six screenshots from the emulated 393px phone")
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    html = args.html.read_bytes()
    print("Renderer SHA256:", hashlib.sha256(html).hexdigest())
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        for size in SIZES:
            test_phone(browser, html.decode(), size, args.screenshots)
        for size in ((320, 680), (393, 852), (740, 360), (1024, 600)):
            test_workspaces(browser, html.decode(), size, args.screenshots if size[0] == 393 else None)
        test_large_board(browser, html.decode())
        test_desktop(browser, html.decode())


if __name__ == "__main__":
    main()
