"""Desktop overlay drawers and touch fallbacks; real renderer, simulated host.

CHROMIUM=/path/to/chrome python3 tests/ui/side_panels.py [--shots /tmp/dir]
"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from studio import mount, take


def check_desktop(browser, html, kind, width, shots):
    page, errors, blocked = mount(browser, (width, 820 if width > 900 else 600), kind, html)
    get = page.locator
    tag = f"renderer-{kind}-{width}-"
    try:
        # No reserved gutter and no hidden duplicates, even before any mouse input.
        expect(get("#navPanel")).to_be_hidden()
        expect(get("#navToggle")).to_have_attribute("aria-expanded", "false")
        assert get("#hub").bounding_box()["x"] == 0
        assert get("#navToggle").bounding_box()["x"] + 44 <= get("#hubTitle").bounding_box()["x"]
        expect(get("#atlasRail")).to_have_count(0)
        page.wait_for_function("() => document.querySelector('.atlas-preview canvas').width > 1")
        take(page, shots, tag + "boards")
        gallery = get(".bcard").first.bounding_box()
        get("#atlasSearch").focus()
        page.mouse.move(2, 300)
        expect(get("#navPanel")).to_be_visible()
        expect(get("#atlasSearch")).to_be_focused()
        get("#navSettings").hover()
        page.wait_for_timeout(280)
        expect(get("#navPanel")).to_be_visible()
        assert get(".bcard").first.bounding_box() == gallery
        take(page, shots, tag + "menu")
        page.mouse.move(width - 30, 320)
        expect(get("#navPanel")).to_be_hidden()
        assert get(".bcard").first.bounding_box() == gallery

        get("#navToggle").press("Enter")
        expect(get("#navBoards")).to_be_focused()
        page.mouse.move(2, 200)
        page.mouse.move(width - 20, 200)
        page.wait_for_timeout(280)
        expect(get("#navPanel")).to_be_visible()
        page.keyboard.press("Escape")
        expect(get("#navPanel")).to_be_hidden()
        expect(get("#navToggle")).to_be_focused()
        get("#navToggle").press("Space")
        expect(get("#navBoards")).to_be_focused()
        if width >= 900:
            # Only an explicit pin may resize the workspace; a split-pane browser
            # can shrink it below the pin threshold without changing that setting.
            get("#navPin").click()
            page.mouse.move(width - 50, 450)
            expect(get("#navPin")).to_have_attribute("aria-pressed", "true")
            assert get("#hub").bounding_box()["x"] > 200
            page.set_viewport_size(dict(width=561, height=600))
            expect(get("#navPanel")).to_be_hidden()
            assert get("#hub").bounding_box()["x"] == 0
            page.set_viewport_size(dict(width=width, height=820 if width > 900 else 600))
            expect(get("#navPin")).to_have_attribute("aria-pressed", "true")
            get("#navPin").click()
            expect(get("#navPanel")).to_be_hidden()
        else:
            expect(get("#navPin")).to_be_hidden()
            page.keyboard.press("Escape")
        get(".bopen").first.click()
        expect(get("#wrap")).to_be_visible()
        canvas = get("#wrap").bounding_box()
        page.mouse.move(1, 200)
        expect(get("#navPanel")).to_be_visible()
        assert get("#wrap").bounding_box() == canvas
        page.mouse.move(width - 30, 310)
        expect(get("#navPanel")).to_be_hidden()
        page.evaluate("openNoteFocus(state.notes[0],true)")
        expect(get("#nfEditor")).to_be_focused()
        expect(get("#nfTplPanel")).to_be_hidden()
        paper = get("#nfPaper").bounding_box()
        take(page, shots, tag + "editor")
        get("#nfEditor").press("Control+a")
        selection = page.evaluate("getSelection().toString()")
        assert "Сценарий ролика" in selection
        page.mouse.move(2, 350)
        expect(get("#nfTplPanel")).to_be_visible()
        assert get("#nfPaper").bounding_box() == paper
        assert page.evaluate("getSelection().toString()") == selection
        expect(get("#nfEditor")).to_be_focused()
        assert get("#nfTplPanel").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
        assert get("#nfTplGrid button").nth(2).bounding_box()["y"] > get("#nfTplGrid button").first.bounding_box()["y"]
        take(page, shots, tag + "paper")
        page.keyboard.press("Escape")
        expect(get("#nfTplPanel")).to_be_hidden()
        expect(get("#nfEditor")).to_be_focused()
        expect(get("#noteFocus")).to_be_visible()
        page.mouse.move(width - 30, 350)
        get("#atlasPaperToggle").press("Space")
        expect(get(".nf-tpl.on")).to_be_focused()
        page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        expect(get(".nf-tpl.on")).to_be_focused()
        page.keyboard.press("Escape")
        expect(get("#atlasPaperToggle")).to_be_focused()
        expect(get("#nfTplPanel")).to_be_hidden()
        assert get("#nfPaper").bounding_box() == paper
        get("#atlasPaperToggle").hover()
        expect(get("#nfTplPanel")).to_be_visible()
        get("#nfLinesChk").click()
        page.mouse.move(width - 50, 370)
        expect(get("#nfTplPanel")).to_be_hidden()
        expect(get("#nfEditor")).to_contain_text("Сценарий ролика")
        assert page.evaluate("state.links.length === 1 && db.boardLinks.length === 1")
        assert not page.evaluate("qaRequests.some(q => q.cmd === 'openBrowser')")
        assert not errors and not blocked, (errors, blocked)
        print("PASS", tag, "edge/keyboard, stable canvas, pin, drawer, selection", flush=True)
    finally:
        page.context.close()


def check_touch(browser, html, kind):
    android = kind == "android"
    page, errors, blocked = mount(browser, (390, 844) if android else (1024, 740), kind, html, touch=True)
    get = page.locator
    try:
        get("#navToggle").tap()
        expect(get("#navPanel")).to_be_visible()
        get("#fmCloseMenu" if android else "#navToggle").tap()
        expect(get("#navPanel")).to_be_hidden()
        get(".bopen").first.tap()
        expect(get("#wrap")).to_be_visible()
        page.evaluate("openNoteFocus(state.notes[0],true)")
        if android:
            expect(get("#atlasPaperToggle")).to_have_count(0)
            get("#nfDock [data-group=paper]").tap()
        else:
            get("#atlasPaperToggle").tap()
        expect(get("#nfTplPanel")).to_be_visible()
        get("#nfTplGrid button").nth(1).tap()
        expect(get("#nfTplPanel")).to_be_visible()
        get("#nfFold" if android else "#atlasPaperToggle").tap()
        expect(get("#nfTplPanel")).to_be_hidden()
        expect(get("#nfEditor")).to_contain_text("Сценарий ролика")
        assert not errors and not blocked, (errors, blocked)
        print("PASS", kind, "touch open, pick and dismiss", flush=True)
    finally:
        page.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--shots", type=Path)
    opt = parser.parse_args()
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get("CHROMIUM")) as browser:
            for platform, size in [("windows", 1366), ("linux", 900), ("windows", 561)]:
                check_desktop(browser, html, platform, size, opt.shots)
            for platform in ["windows", "android"]:
                check_touch(browser, html, platform)
