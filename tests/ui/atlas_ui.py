"""Open actual FNS entry points, not hidden compatibility controls."""


def open_tray(page):
    toggle = page.locator("#navToggle")
    if toggle.get_attribute("aria-expanded") != "true":
        toggle.press("Enter")


def open_settings(page):
    old = page.locator("#themeBtnHub, #themeBtn").filter(visible=True).first
    if old.count():
        old.click()
    else:
        open_tray(page)
        page.locator("#navSettings").click()


def open_extra(page, section):
    action = page.locator("#navExtraActions #nav" + section)
    if action.count():
        open_tray(page)
        action.click()
        return
    open_settings(page)
    extras = page.locator("#atlasExtras")
    if not extras.evaluate("e => e.open"):
        extras.locator("summary").click()
    page.locator("#atlasnav" + section).click()
