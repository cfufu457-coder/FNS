"""Open the user-facing Extras menu in the board-first FNS interface."""


def open_extra(page, section):
    page.locator("#themeBtnHub").click()
    extras = page.locator("#atlasExtras")
    if not extras.evaluate("e => e.open"):
        extras.locator("summary").click()
    page.locator("#atlasnav" + section).click()
