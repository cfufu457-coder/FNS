"""Standalone preview only. Real same-origin tabs, disposable browser storage.

CHROMIUM=/path/to/chrome python3 tests/ui/storage_tabs.py
"""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from atlas_ui import open_settings
from smoke import APP, route_offline

ROOT = Path(__file__).resolve().parents[2]
PROFILE = {
    "boards": [
        {"id": "a", "name": "План", "notes": [], "links": []},
        {"id": "b", "name": "Идеи", "notes": [], "links": []}
    ],
    "boardLinks": [["a", "b"]],
    "settings": {"lang": "ru", "transition": False, "askTrain": False,
                 "cutsceneOn": False, "cfufixEnabled": False, "cfufixTourDone": True}
}


def preview(browser, html, errors):
    ctx = browser.new_context(accept_downloads=True)
    ctx.set_default_timeout(6000)
    ctx.route("**/*", lambda route: route_offline(route, html, None))
    ctx.on("page", lambda page: page.on("pageerror", lambda e: errors.append(str(e))))
    return ctx


def tab(ctx, legacy=None):
    page = ctx.new_page()
    if legacy:
        key, value = legacy
        page.add_init_script("localStorage.setItem(" + json.dumps(key) +
                             ", JSON.stringify(" + json.dumps(value) + "))")
    page.goto(APP)
    page.wait_for_function("() => started && !FNS_NATIVE")
    return page


def durable(page):
    return page.evaluate("idbGet('db')")


def title(page, index):
    return page.locator(".bcard h3").nth(index)


def saved(page):
    page.wait_for_function("() => persisted === revision && !savePending")
    assert page.locator("#storageIssue").count() == 0


def edit_and_recover(browser, html, errors):
    ctx = preview(browser, html, errors)
    a = tab(ctx, ("detectiveBoardsV2", PROFILE))
    b = tab(ctx)
    assert a.evaluate("db.boardLinks") == b.evaluate("db.boardLinks") == [["a", "b"]]
    title(a, 0).fill("Сохранено в A")
    saved(a)
    # A passive reader gets no warning. Even inspecting the current durable
    # record must not let B write from its older in-memory snapshot.
    assert durable(b)["boards"][0]["name"] == "Сохранено в A"
    saved(b)
    rev = b.evaluate("revision")
    b.locator(".bcard").nth(1).click(position={"x": 6, "y": 50})
    expect(b.locator("#home")).to_be_visible()
    with b.expect_download() as passive_copy:
        b.evaluate("exportWorkspace()")
    assert json.loads(passive_copy.value.path().read_bytes())["boards"][0]["name"] == "План"
    b.locator("#home").click()
    assert b.evaluate("revision") == rev
    saved(b)
    b.locator("#newBoard").click()
    b.locator("#add").click()
    b.locator("#nfEditor").fill("Черновик B")
    warning = b.locator("#storageIssue")
    expect(warning).to_contain_text("Другая вкладка")
    assert b.evaluate("persisted < revision")
    assert b.evaluate("!dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    b.locator("#nfEditor").fill("Черновик B, даже после конфликта")
    with b.expect_download() as downloaded:
        warning.locator("button").click()
    backup = downloaded.value.path()
    payload = json.loads(backup.read_bytes())
    assert payload["format"] == "fns-workspace"
    assert payload["boards"][0]["name"] == "План"
    assert "даже после конфликта" in payload["boards"][2]["notes"][0]["html"]
    assert payload["boardLinks"] == [["a", "b"]]
    assert b.evaluate("flushDb().then(()=>false,()=>true)")
    assert b.evaluate("persisted < revision")
    expect(warning).to_be_visible()

    # Winner can keep editing; a newly opened tab reads only its durable data.
    title(a, 1).fill("Снова A")
    saved(a)
    c = tab(ctx)
    assert c.evaluate("db.boards.map(b=>b.name)") == ["Сохранено в A", "Снова A"]
    # Recovery is explicit: import the second snapshot as copies.
    c.locator("#importFile").set_input_files(backup)
    c.wait_for_function("() => db.boards.length === 5 && !importingTransfer")
    saved(c)
    c.reload()
    c.wait_for_function("() => started")
    assert c.evaluate("db.boards.slice(0,2).map(b=>b.name)") == ["Сохранено в A", "Снова A"]
    assert "даже после конфликта" in c.evaluate("db.boards[4].notes[0].html")
    assert c.evaluate("db.boardLinks.length") == 2
    ctx.close()
    print("PASS: stale writer blocked; editor draft exported, reimported as copies and reloaded")


def legacy_and_race(browser, html, errors):
    ctx = preview(browser, html, errors)
    setup = tab(ctx)
    # Seed exactly the unversioned record format emitted before tab guards.
    setup.evaluate("""async source => {
        const d = await idb();
        await new Promise((ok,fail) => {
            const tx = d.transaction('kv','readwrite');
            tx.oncomplete = () => ok();
            tx.onabort = () => fail(tx.error);
            tx.objectStore('kv').put(source, 'db');
        });
    }""", PROFILE)
    setup.close()
    # Test the first guarded write from a legacy record, then a later race
    # opening an already stamped workspace. Only one transaction may commit.
    for i in range(2):
        pages = [tab(ctx), tab(ctx)]
        initial = durable(pages[0])
        assert initial == durable(pages[1])
        for page in pages:
            saved(page)
            assert page.evaluate("db.boardLinks") == [["a", "b"]]
        for j, page in enumerate(pages):
            page.evaluate("""({j,i})=>{
                window.channel = new BroadcastChannel('FNS-test');
                window.commit = async () => {
                    db.boards[j].name = 'race-' + i + '-' + j;
                    persistDb();
                    try { await flushDb(); window.outcome = 'saved'; }
                    catch (e) { showStorageError(e); window.outcome = 'blocked'; }
                };
                channel.onmessage = commit;
            }""", {"j": j, "i": i})
        pages[0].evaluate("() => { channel.postMessage('go'); commit(); }")
        for page in pages:
            page.wait_for_function("() => !!window.outcome")
        outcomes = [page.evaluate("window.outcome") for page in pages]
        assert sorted(outcomes) == ["blocked", "saved"]
        winner = outcomes.index("saved")
        loser = 1 - winner
        saved(pages[winner])
        expect(pages[loser].locator("#storageIssue")).to_contain_text("Другая вкладка")
        actual = durable(pages[loser])["boards"]
        assert actual[winner]["name"] == f"race-{i}-{winner}"
        assert actual[loser]["name"] == initial["boards"][loser]["name"]
        for page in pages:
            page.close()
    ctx.close()
    print("PASS: simultaneous first and later writers, legacy IndexedDB migration, no passive warnings")


def single_and_abort(browser, html, errors):
    ctx = preview(browser, html, errors)
    page = tab(ctx, ("detectiveBoard", {"name": "До переноса", "notes": [], "links": []}))
    assert page.evaluate("db.boards[0].name") == "До переноса"
    page.evaluate("setLang('ru'); flushDb()")
    saved(page)
    page.reload()
    page.wait_for_function("() => started")
    assert page.evaluate("db.boards[0].name") == "До переноса"
    prior = durable(page)
    # A synchronous second-put failure must not commit the first put or
    # advance this tab's stamp. A retry in the same tab should succeed.
    page.evaluate("""() => {
        const put = IDBObjectStore.prototype.put;
        let calls = 0;
        IDBObjectStore.prototype.put = function(...args) {
            if (++calls === 2) {
                IDBObjectStore.prototype.put = put;
                throw new DOMException('Test quota', 'QuotaExceededError');
            }
            return put.apply(this, args);
        };
        db.boards[0].name = 'После переноса';
        persistDb();
    }""")
    expect(page.locator("#storageIssue")).to_contain_text("Test quota")
    assert durable(page) == prior
    page.locator("#storageIssue button").click()
    saved(page)
    page.reload()
    page.wait_for_function("() => started")
    assert page.evaluate("db.boards[0].name") == "После переноса"
    assert page.evaluate("JSON.parse(localStorage.getItem('detectiveBoard')).name") == "До переноса"
    assert page.evaluate("dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    # Paper controls mutate the note directly, not via a text input event.
    page.evaluate("() => { db.settings.transition = false; enterBoard(db.boards[0]); }")
    page.locator("#add").click()
    saved(page)
    page.locator("#atlasPaperToggle").press("Space")
    page.locator(".nf-tpl").nth(1).click()
    saved(page)
    paper = page.evaluate("focusNote.tpl")
    assert durable(page)["boards"][0]["notes"][0]["tpl"] == paper
    page.locator("#nfLinesChk").uncheck()
    saved(page)
    assert not durable(page)["boards"][0]["notes"][0]["paperLines"]
    ctx.close()
    print("PASS: single tab, old localStorage migration, transaction abort, retry and reload")


def modal_and_unload(browser, html, errors):
    ctx = preview(browser, html, errors)
    a = tab(ctx, ("detectiveBoardsV2", PROFILE))
    b = tab(ctx)
    b.set_viewport_size({"width": 320, "height": 650})
    # No alert or focus theft on opening a modal in a clean tab.
    open_settings(b)
    if not b.locator("#atlasExtras").evaluate("(el) => el.open"):
        b.locator("#atlasExtras > summary").click()
    b.locator("#atlasQuick").click()
    expect(b.locator("#quickText")).to_be_focused()
    saved(b)
    assert b.evaluate("dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    title(a, 0).fill("Из A")
    saved(a)
    b.locator("#quickText").fill("Из B")
    b.locator("#quickSave").click()
    alert = b.locator("#fnsQuickNote #storageIssue[role=alert]")
    expect(alert).to_contain_text("Другая вкладка")
    button = alert.get_by_role("button", name="Сохранить всё в файл")
    expect(button).to_be_in_viewport()
    # The recovery action must be reachable within the dialog's focus trap.
    for _ in range(6):
        b.keyboard.press("Tab")
        if button.evaluate("b => document.activeElement === b"):
            break
    expect(button).to_be_focused()
    with b.expect_download() as downloaded:
        b.keyboard.press("Enter")
    copy = json.loads(downloaded.value.path().read_bytes())
    assert copy["boards"][-1]["notes"][0]["text"] == "Из B"
    b.locator("#quickCancel").click()
    expect(b.locator("body > #storageIssue")).to_be_visible()
    assert durable(b)["boards"][0]["name"] == "Из A"
    # No real closing or OS prompts here. Cover the pending debounce interval
    # precisely with a cancelable beforeunload event in the same JS task.
    assert a.evaluate("""() => {
        db.boards[1].name = 'Из A ещё раз';
        persistDb();
        return !dispatchEvent(new Event('beforeunload', {cancelable:true}));
    }""")
    saved(a)
    assert a.evaluate("dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    ctx.close()
    print("PASS: 320px modal, keyboard backup, close/reparent, dirty-only unload event")


def failed_open(browser, html, errors):
    ctx = preview(browser, html, errors)
    page = tab(ctx, ("detectiveBoardsV2", PROFILE))
    page.evaluate("""async () => {
        const d = await idb();
        await new Promise((ok,fail) => {
            const tx = d.transaction('kv','readwrite');
            tx.oncomplete = () => ok();
            tx.onabort = () => fail(tx.error);
            tx.objectStore('kv').put('orphan', 'db:stamp');
        });
    }""")
    page.reload()
    expect(page.locator("#storageIssue")).to_be_visible()
    assert page.evaluate("!started && document.body.inert && !document.querySelector('#storageIssue button')")
    assert page.evaluate("idbGet('db:stamp')") == "orphan"
    assert durable(page) is None
    ctx.close()
    print("PASS: malformed metadata cannot silently fall back to an old localStorage copy")


if __name__ == "__main__":
    app = (ROOT / "assets/index.html").read_text("utf-8")
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        try:
            edit_and_recover(browser, app, errors)
            legacy_and_race(browser, app, errors)
            single_and_abort(browser, app, errors)
            modal_and_unload(browser, app, errors)
            failed_open(browser, app, errors)
            assert not errors, errors
        finally:
            browser.close()
