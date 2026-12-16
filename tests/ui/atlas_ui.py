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
    open_tray(page)
    page.locator("#navExtraActions #nav" + section).click()
