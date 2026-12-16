"""Import regression for FNS's offline preview and actual Rust transfer code.

Only native transport and dialogs are simulated. The test uses disposable
profiles and the shipped HTML. Build with cargo build --locked --example
ipc_smoke, then pass target/debug/examples/ipc_smoke as the only argument.
"""
import argparse
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from cross_device import Device, SKETCH, open_device
from smoke import APP, route_offline

ROOT = Path(__file__).resolve().parents[2]
PROFILE = {
    "boards": [], "boardLinks": [],
    "settings": {"lang": "ru", "appOpacity": 85, "bgOpacity": 80,
                 "transition": False, "askTrain": False, "cutsceneOn": False,
                 "cfufixEnabled": False},
    "theme": {"thread": "#000022", "b1": "#acffec"},
}


def transfer(page, data, edit=False):
    return page.evaluate("""async ({data, edit}) => {
        const file = new File([new Uint8Array(data)], 'Проект.fns.json',
                              {type:'application/json'});
        const pending = importBoards(file);
        if (edit) {
            // A change made after selecting a file but before its bytes arrive.
            db.settings.appOpacity = 42;
            db.theme.thread = '#efb7c8';
            delete db.theme.b1;
            persistDb();
        }
        try {
            await pending;
            return null;
        } catch (e) {
            return e.message;
        }
    }""", {"data": list(data), "edit": edit})


def check(page):
    page.wait_for_function("() => started")
    page.evaluate("() => flushDb()")
    before = page.evaluate("() => JSON.stringify(db)")
    # A bad byte must not be silently turned into a replacement character;
    # neither should an incomplete stroke be discarded from a valid drawing.
    damaged = [SKETCH[0], {**SKETCH[1], "points": [[12, 13]]}]
    rejected = [
        b'{"board":{"name":"\xff","notes":[],"links":[]}}',
        json.dumps({"board": {"notes": [], "links": [], "sketch": damaged}}).encode(),
        b'{"app":"Other","board":{"notes":[],"links":[]}}',
        b'{"board":{"notes":[],"links":[]},"boards":[]}',
        b'{"notes":[{"id":"a","paper_lines":false,"paperLines":true}]}',
    ]
    for bad in rejected:
        assert transfer(page, bad), bad[:96]
        assert page.evaluate("() => JSON.stringify(db)") == before

    full = {"app": "FNS", "format": "fns-workspace", "version": 1,
            "boards": [{"id": "b", "name": "План", "notes": [], "links": [], "sketch": SKETCH}],
            "boardLinks": [], "settings": {"lang": "en", "appOpacity": 99, "bgOpacity": 60,
                                          "askTrain": True, "cutsceneOn": False},
            "theme": {"thread": "#334455", "b1": "#789012", "b2": "#abcdef"}}
    assert not transfer(page, json.dumps(full).encode(), edit=True)
    state = page.evaluate("() => db")
    assert state["settings"]["appOpacity"] == 42
    assert state["settings"]["bgOpacity"] == 60 and state["settings"]["lang"] == "en"
    assert state["theme"] == {"thread": "#efb7c8", "b2": "#abcdef"}

    # Files resaved by an older Windows editor can have a UTF-16 BOM.
    for bom, encoding in [(b"", "utf-8-sig"), (b"\xff\xfe", "utf-16-le"), (b"\xfe\xff", "utf-16-be")]:
        board = {"app": "FNS", "board": {"name": "Привет 🌙 " + encoding, "notes": [], "links": []}}
        data = bom + json.dumps(board, ensure_ascii=False).encode(encoding)
        assert not transfer(page, data), encoding

    old = {"boards": [
        {"id": 77, "name": "Старый проект", "links": [], "notes": [
            {"id": 7, "text": "Важно", "paper_lines": False,
             "marks": [{"id": 8}, {"id": 9}], "mark_links": [[8, 9]]}]},
        {"id": 88, "name": "Связи", "notes": [], "links": []}],
        "board_links": [[77, 88]]}
    assert not transfer(page, json.dumps(old).encode())
    page.evaluate("() => flushDb()")
    page.reload()
    page.wait_for_function("() => started")
    saved = page.evaluate("() => db")
    assert len(saved["boards"]) == 6 and saved["boards"][0]["sketch"] == SKETCH
    # Studio no longer offers automatic startup prompts, but older clients
    # must still get both settings back from a re-exported workspace.
    exported = page.evaluate("() => makeWorkspace().settings")
    assert exported["askTrain"] is True and exported["cutsceneOn"] is False
    assert page.locator("#trainToggle, #cutsceneToggle, #trainAsk.show").count() == 0
    assert page.evaluate("!window.fnsDismissCutscene")
    assert [b["name"] for b in saved["boards"][1:4]] == [
        "Привет 🌙 utf-8-sig", "Привет 🌙 utf-16-le", "Привет 🌙 utf-16-be"]
    first, second = saved["boards"][-2:]
    assert saved["boardLinks"] == [[first["id"], second["id"]]]
    note = first["notes"][0]
    assert not note["paperLines"]
    assert note["markLinks"] == [[mark["id"] for mark in note["marks"]]]


def run(exe):
    html = (ROOT / "assets/index.html").read_text("utf-8")
    engine = "WEBKIT" if os.environ.get("WEBKIT") else "CHROMIUM"
    with sync_playwright() as pw, TemporaryDirectory(prefix="fns-restore-") as root:
        browser = getattr(pw, engine.lower()).launch(headless=True, executable_path=os.environ.get(engine))
        host = Device(exe, root, "android")
        try:
            host.seed(PROFILE)
            page, errors = open_device(browser, html, host)
            check(page)
            assert not errors, errors
            assert len(host.snapshot()["boards"]) == 6
            page.context.close()
            def preview(key, source):
                tab = browser.new_page()
                tab.on("pageerror", lambda e: errors.append(str(e)))
                tab.add_init_script("localStorage.setItem(" + json.dumps(key) + ", JSON.stringify(" +
                                    json.dumps(source) + "))")
                tab.route("**/*", lambda route: route_offline(route, html, None))
                tab.goto(APP)
                return tab

            tab = preview("detectiveBoardsV2", PROFILE)
            check(tab)
            tab.close()
            old = {"name": "Ещё пустая доска", "notes": [], "links": []}
            tab = preview("detectiveBoard", old)
            tab.wait_for_function("() => started")
            tab.evaluate("() => {persistDb(); return flushDb()}")
            tab.reload()
            tab.wait_for_function("() => started")
            assert tab.evaluate("db.boards.map(b => b.name)") == [old["name"]]
            tab.close()
            tab = preview("detectiveBoard", {**old, "notes": "broken"})
            tab.locator("#storageIssue").wait_for(state="visible")
            assert tab.evaluate("!started && document.body.inert")
            assert tab.evaluate("JSON.parse(localStorage.getItem('detectiveBoard')).notes") == "broken"
            tab.close()
            assert not errors, errors
            print("PASS: failed import isolation, live settings, Unicode, legacy links and drawings on reload")
        finally:
            browser.close()
            host.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("ipc_smoke", type=Path)
    run(cli.parse_args().ipc_smoke)

