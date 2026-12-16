"""Consolidated FNS popup through its shipped renderer (host IPC simulated).

Run with CHROMIUM=/path/to/chrome python3 tests/ui/menu_actions.py.
Pass a different rendered index.html as the only argument for candidate review.
No websites, profiles, or OS integrations are used.
"""
from pathlib import Path
import os
import sys

from playwright.sync_api import expect, sync_playwright
from studio import mount


PRIMARY = {
    "navBoards": ("Доски", "Boards"),
    "fnsOpenBrowser": ("Браузер", "Browser"),
    "navSettings": ("Настройки", "Settings"),
}
EXTRAS = {
    "navNotes": ("Заметки", "Notes"),
    "navToday": ("На сегодня", "Today"),
    "navCalendar": ("Календарь", "Calendar"),
    "quickNoteNav": ("Быстрая заметка", "Quick note"),
}


def open_keyboard(page):
    v = page.locator
    expect(v("#navPanel")).to_be_hidden()
    trigger = v("#navToggle")
    trigger.focus()
    page.keyboard.press("Enter")
    expect(trigger).to_have_attribute("aria-expanded", "true")
    expect(v("#navPanel")).to_be_visible()
    expect(v("#navBoards")).to_be_focused()


def hidden(page):
    expect(page.locator("#navPanel")).to_be_hidden()
    expect(page.locator("#navToggle")).to_have_attribute("aria-expanded", "false")


def menu_inventory(page, language=0):
    v = page.locator
    name = ("Дополнения", "Extras")[language]
    expect(v("#navPanel").get_by_role("region", name=name, exact=True)).to_have_count(1)
    expect(v("#navExtrasTitle")).to_have_text(name)
    assert v("#navExtrasTitle").evaluate("""e => {
        const {width,height}=e.getBoundingClientRect();
        return width<=1 && height<=1;
    }"""), "the group name is accessible, not a visual row"
    slot, sizes = v("#navExtraActions").evaluate("""e => {
        const {x,width}=e.getBoundingClientRect();
        // Compare in one layout snapshot while the drawer may be sliding in.
        return [{x,width}, [...e.querySelectorAll(':scope > button')].map(n => {
            const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
        })];
    }""")
    assert len(sizes) == 4 and slot, (sizes, slot)
    assert all(abs(x-slot['x']) <= 1 and abs(w-slot['width']) <= 1 for x,y,w,h in sizes), (sizes, slot)
    assert all(a[1]+a[3] <= b[1]+1 for a,b in zip(sizes,sizes[1:])), sizes
    for parent, items in (("#navItems", PRIMARY), ("#navExtras #navExtraActions", EXTRAS)):
        group = v(f"#navPanel {parent}")
        expect(group).to_have_count(1)
        for action, spellings in items.items():
            expect(v(f'button[id="{action}"]')).to_have_count(1)
            item = group.get_by_role("button", name=spellings[language], exact=True)
            expect(item).to_be_visible()
            assert item.get_attribute("id") == action, action


def tab_to(page, target):
    """Use actual sequential focus, rather than scripting the nominated button."""
    for _ in range(24):
        if target.evaluate("el => el === document.activeElement"):
            return
        page.keyboard.press("Tab")
    expect(target).to_be_focused()


def choose_keyboard(page, action):
    open_keyboard(page)
    item = page.locator("#navPanel #" + action)
    tab_to(page, item)
    page.keyboard.press("Enter")
    hidden(page)


def desktop(browser, html, size, motion):
    page, errors, blocked = mount(browser, size, "windows", html)
    v = page.locator
    k = page.keyboard
    try:
        page.emulate_media(reduced_motion=motion)
        assert page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches") == (motion == "reduce")
        hidden(page)
        expect(v("#themeBtnHub")).to_be_hidden()
        expect(v("#atlasBrowser")).to_be_hidden()
        expect(page.get_by_role("button", name="Браузер", exact=True)).to_have_count(0)
        gallery = v(".bcard").first.bounding_box()
        focus = v("#newBoard")
        focus.focus()
        rail = v("#navRail").bounding_box()
        assert rail and rail["width"] >= 24, rail
        rail_x = rail["x"] + rail["width"] - 4
        # A narrow split view may put the leading edge of a card in the same
        # strip. Find a blank part of the gallery while still testing the wide
        # end of the hotspot, not only the first few pixels at the window edge.
        rail_y = page.evaluate('''x => {
          for (let y=136;y<innerHeight-8;y+=8) {
            const hit=document.elementFromPoint(x,y);
            if (hit && hit.matches('#hub,#hubScroll,#hubCards,#hubInner,#hubTop')) return y;
          }
          return null;
        }''', rail_x)
        assert rail_y is not None, (size, rail)
        page.mouse.move(rail_x, rail_y)
        expect(v("#navPanel")).to_be_visible()
        if motion == "reduce":
            expect(v("#navPanel")).to_have_css("animation-duration", "0s")
        expect(focus).to_be_focused()
        menu_inventory(page)
        box = v("#navPanel").bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= size[0], (size, box)
        assert box["y"] >= 0 and 0 <= size[1] - box["y"] - box["height"] <= 18, (size, box)
        assert v(".bcard").first.bounding_box() == gallery, "hover must not resize the workspace"
        page.mouse.move(size[0] - 25, 350)
        hidden(page)

        open_keyboard(page)
        tab_to(page, v("#quickNoteNav"))
        # Mouse movement out of the popup must not collapse a keyboard session.
        page.mouse.move(2, 300)
        page.mouse.move(size[0] - 25, 350)
        page.wait_for_timeout(250)
        expect(v("#navPanel")).to_be_visible()
        k.press("Escape")
        hidden(page)
        expect(v("#navToggle")).to_be_focused()

        # Every shortcut must open the original surface via its real UI.
        choose_keyboard(page, "navNotes")
        expect(v("#fnsNotes")).to_be_visible()
        expect(v("#fnsNotesTitle")).to_be_focused()
        expect(v(".fns-note-preview")).to_have_count(3)
        expect(v(".fns-note-preview").filter(has_text="Пересадить монстеру.")).to_have_count(1)
        k.press("Escape")
        expect(v("#fnsNotes")).to_be_hidden()

        choose_keyboard(page, "navToday")
        expect(v("#fnsDailyDialog")).to_be_visible()
        expect(v("#daily-title-input")).to_have_value("График работы")
        k.press("Escape")
        expect(v("#fnsDailyDialog")).to_be_hidden()

        choose_keyboard(page, "navCalendar")
        expect(v("#fnsPlannerDialog")).to_be_visible()
        expect(v("#fnsPlannerDialog [data-planner-day='2026-12-16']")).to_be_visible()
        k.press("Escape")
        expect(v("#fnsPlannerDialog")).to_be_hidden()

        choose_keyboard(page, "quickNoteNav")
        expect(v("#fnsQuickNote")).to_be_visible()
        expect(v("#quickText")).to_be_focused()
        v("#quickText").fill("Добавлено из нового меню")
        v("#quickDestination").select_option("b1")
        v("#quickSave").click()
        expect(v("#fnsQuickNote")).to_be_hidden()
        page.wait_for_function("""() => qaWorkspace.boards.find(b=>b.id==='b1').notes
          .filter(n=>n.text==='Добавлено из нового меню').length===1""")
        assert page.evaluate("db.boardLinks[0].join(':')") == "b1:b2"

        # Jumping to a named board and going home use the same overlay.
        open_keyboard(page)
        jump = v("#navPanel [data-board=b2]")
        expect(jump).to_have_count(1)
        tab_to(page, jump)
        k.press("Enter")
        hidden(page)
        expect(v("#wrap")).to_be_visible()
        expect(v("#logo")).to_have_text("Дом и уют")
        expect(v("#themeBtn")).to_be_hidden()
        expect(v("#atlasBoardBrowser")).to_be_visible()

        # The browser launch is adjacent, not a document/iframe inside this view.
        choose_keyboard(page, "fnsOpenBrowser")
        packets = page.evaluate("qaRequests.filter(q=>q.cmd==='openBrowser').map(q=>q.data??null)")
        assert packets == [None], packets
        expect(v("iframe")).to_have_count(0)
        expect(v("#logo")).to_have_text("Дом и уют")
        expect(v("#wrap")).to_be_visible()
        choose_keyboard(page, "navBoards")
        expect(v("#hub")).to_be_visible()

        choose_keyboard(page, "navSettings")
        expect(v("#themePanel")).to_be_visible()
        expect(v("#atlasSettingsClose")).to_be_focused()
        # The compatibility entry remains behind Settings, not duplicated in the popup.
        expect(v("#themePanel #atlasExtras")).to_be_visible()
        advanced = v("#atlasSettings > summary")
        advanced.click()
        for name in ("Notes", "Today", "Calendar"):
            v("#navPref-show" + name).uncheck()
        k.press("Escape")
        expect(v("#themePanel")).to_be_hidden()
        expect(v("#navToggle")).to_be_focused()
        open_keyboard(page)
        for disabled in ("navNotes", "navToday", "navCalendar"):
            expect(v("#navExtras #" + disabled)).to_be_hidden()
        expect(v("#navExtras #quickNoteNav")).to_be_visible()
        k.press("Escape")

        choose_keyboard(page, "navSettings")
        if not v("#atlasSettings").evaluate("el=>el.open"):
            advanced.click()
        for name in ("Notes", "Today", "Calendar"):
            v("#navPref-show" + name).check()
        v('#langSeg [data-lang=en]').click()
        k.press("Escape")
        open_keyboard(page)
        menu_inventory(page, language=1)
        k.press("Escape")
        hidden(page)
        expect(v("#navToggle")).to_be_focused()
        if size[0] >= 900:
            open_keyboard(page)
            v("#navPin").press("Enter")
            expect(v("#navPin")).to_have_attribute("aria-pressed", "true")
            v("#navSettings").press("Enter")
            expect(v("#atlasSettingsClose")).to_be_focused()
            k.press("Escape")
            expect(v("#themePanel")).to_be_hidden()
            expect(v("#navPanel")).to_be_visible()
            expect(v("#navSettings")).to_be_focused()
            v("#navPin").press("Enter")
            hidden(page)
        assert not errors and not blocked, (errors, blocked)
        print(f"PASS Windows renderer {size} {motion}: hover, keyboard, all routes, browser isolation, prefs, language")
    finally:
        page.context.close()


def touch(browser, html, platform):
    size = (390, 844) if platform == "android" else (1024, 740)
    page, errors, blocked = mount(browser, size, platform, html, touch=True)
    v = page.locator
    try:
        hidden(page)
        if platform == "android":
            expect(v("#fmBrowser")).to_be_visible()
            v("#fmBrowser").tap()
            assert page.evaluate("qaRequests.filter(q=>q.cmd==='openBrowser').map(q=>q.data??null)") == [None]

        def open_touch_quick():
            v("#navToggle").tap()
            expect(v("#navPanel")).to_be_visible()
            if platform == "android":
                # Android retains its existing touch layout and Settings route.
                expect(v("#navExtras")).to_have_count(0)
                v("#navSettings").tap()
                expect(v("#themePanel")).to_be_visible()
                if not v("#atlasExtras").evaluate("el=>el.open"):
                    v("#atlasExtras > summary").tap()
                v("#atlasQuick").tap()
            else:
                menu_inventory(page)
                v("#navExtras #quickNoteNav").tap()
        open_touch_quick()
        hidden(page)
        expect(v("#fnsQuickNote")).to_be_visible()
        expect(v("#quickText")).to_be_focused()
        v("#quickText").fill("Сенсорный черновик")
        assert page.evaluate("window.__fnsBackNative()")
        expect(v("#fnsQuickNote")).to_be_hidden()
        open_touch_quick()
        expect(v("#quickText")).to_have_value("Сенсорный черновик")
        assert page.evaluate("window.__fnsBackNative()")
        assert not errors and not blocked, (errors, blocked)
        print(f"PASS {platform} touch: menu inventory, quick note, back and draft")
    finally:
        page.context.close()


if __name__ == "__main__":
    default = Path(__file__).resolve().parents[2] / "assets/index.html"
    html = Path(sys.argv[1] if len(sys.argv) > 1 else default).read_text(encoding="utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM")) as browser:
            desktop(browser, html, (1280, 800), "reduce")
            desktop(browser, html, (561, 600), "no-preference")
            touch(browser, html, "windows")
            touch(browser, html, "android")
