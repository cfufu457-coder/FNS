"""Desktop settings keyboard regression; Chrome renders the shipped HTML.
Only native bridging is mocked, and web traffic is blocked.
CHROMIUM=/path/to/chrome python3 tests/ui/settings_focus.py
"""
from pathlib import Path
import os

from playwright.sync_api import expect, sync_playwright
from studio import mount


def run(browser, html, size, host):
    page, errors, blocked = mount(browser, size, host, html)
    try:
        v = page.locator
        keys = page.keyboard
        panel = page.get_by_role("region", name="Настройки")
        close = v("#atlasSettingsClose")
        trigger = v("#navToggle")

        def open_by_key(toggle_key="Enter"):
            trigger.press(toggle_key)
            expect(v("#navBoards")).to_be_focused()
            v("#navSettings").press("Enter")
            expect(v("#navPanel")).to_be_hidden()

        open_by_key()
        expect(panel).to_be_visible()
        expect(close).to_be_focused()
        expect(v("#themePanel #atlasExtras, #themePanel #atlasExtraActions")).to_have_count(0)
        keys.press("Tab")
        expect(v("#fnsNewNoteDefaults summary")).to_be_focused()
        keys.press("Tab")
        expect(v("#fnsThemeLaunch")).to_be_focused()
        keys.press("Escape")
        expect(panel).to_be_hidden()
        expect(trigger).to_be_focused()

        # Escape dismisses the active child dialog without closing Settings.
        open_by_key("Space")
        assistant = v("#fnsAssistantSettings")
        assistant.focus()
        keys.press("Enter")
        expect(v("dialog[open]")).to_be_visible()
        keys.press("Escape")
        expect(v("dialog[open]")).to_have_count(0)
        expect(panel).to_be_visible()
        expect(assistant).to_be_focused()
        close.focus()
        keys.press("Enter")
        expect(panel).to_be_hidden()
        expect(trigger).to_be_focused()

        # An outside mouse click dismisses the drawer without stealing the
        # clicked control's focus.
        open_by_key()
        expect(close).to_be_focused()
        search = v("#atlasSearch")
        search.click()
        expect(panel).to_be_hidden()
        expect(search).to_be_focused()

        # On a board, the same menu must restore focus even though its former
        # window Settings button is now hidden.
        v(".bopen").first.press("Enter")
        expect(v("#wrap")).to_be_visible()
        expect(v("#themeBtn")).to_be_hidden()
        open_by_key("Space")
        expect(close).to_be_focused()
        keys.press("Escape")
        expect(panel).to_be_hidden()
        expect(trigger).to_be_focused()
        assert not errors and not blocked, (errors, blocked)
        print(f"PASS {host} {size}: Settings entry, Tab, nested Escape, click-outside, focus restore")
    finally:
        page.context.close()


if __name__ == "__main__":
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        try:
            run(browser, html, (900, 600), "windows")
            run(browser, html, (1280, 800), "linux")
        finally:
            browser.close()
