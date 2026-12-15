"""Restored local shortcuts and quick-note boards through real FNS IPC.

cargo build --locked --example ipc_smoke
CHROMIUM=/path/to/chromium python3 tests/ui/capture_backup.py target/debug/examples/ipc_smoke
Uses temporary isolated profiles, Chromium renderers, and the same Rust engine.
"""
from argparse import ArgumentParser
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from daily_backup import open_app, backup, restore
from cross_device import Device

ROOT = Path(__file__).resolve().parents[2]
PROFILE = {"boards":[],"boardLinks":[],"settings":{"lang":"ru","transition":False,
    "askTrain":False,"cutsceneOn":False,"cfufixEnabled":False}}
KEYS = {"quickNote":"Ctrl+Shift+Digit4","search":None,"browser":"Ctrl+Alt+Shift+KeyZ"}
FIRST = "Первый текст <без разметки>\nБыстрая улика"
SECOND = "Вторая запись в той же доске"


def write_capture(page,text):
    expect(page.locator("#fnsQuickNote")).to_be_visible()
    page.locator("#quickText").fill(text)
    # A double submit must be ignored once save starts, or after it completes.
    page.evaluate("""() => {
        const f=document.querySelector('#fnsQuickNote form');
        f.requestSubmit();f.requestSubmit();
    }""")
    expect(page.locator("#fnsQuickNote")).to_be_hidden()
    page.wait_for_function("() => persisted===revision")


def run(exe,html):
    with sync_playwright() as pw, TemporaryDirectory(prefix="fns-q-source-") as a, TemporaryDirectory(prefix="fns-q-restore-") as b:
        browser = pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"))
        windows, linux = Device(exe,a,"windows"), Device(exe,b,"linux")
        source={**PROFILE,"settings":{**PROFILE["settings"],"hotkeys":KEYS}}
        windows.seed(source); linux.seed(PROFILE)
        try:
            page, errors_a, dialogs_a = open_app(browser,html,windows)
            page.keyboard.press("Control+Shift+4")
            write_capture(page,FIRST)
            stored=windows.snapshot()
            assert len(stored["boards"])==1
            first=stored["boards"][0]
            assert stored["settings"]["quickBoardId"]==first["id"]
            assert first["notes"][0]["text"]==FIRST
            assert "&lt;без разметки&gt;" in first["notes"][0]["html"]
            portable=backup(page,windows)
            exported=json.loads(portable)
            assert exported["version"]==1 and exported["settings"]["hotkeys"]==KEYS
            assert "quickDraft" not in exported["settings"]
            page.context.close()
            page, errors_b, dialogs_b = open_app(browser,html,linux)
            restore(page,portable)
            saved=linux.snapshot()
            assert saved["settings"]["hotkeys"]==KEYS
            assert saved["settings"]["quickBoardId"]==saved["boards"][0]["id"]
            assert saved["settings"]["quickBoardId"]!=first["id"]
            page.keyboard.press("Escape")
            expect(page.locator("#themePanel")).to_be_hidden()
            page.keyboard.press("Control+Alt+n")
            expect(page.locator("#fnsQuickNote")).to_be_hidden()
            page.keyboard.press("Control+Shift+4")
            write_capture(page,SECOND)
            saved=linux.snapshot()
            assert len(saved["boards"])==1 and len(saved["boards"][0]["notes"])==2,saved
            assert [n["text"] for n in saved["boards"][0]["notes"]]==[FIRST,SECOND]
            page.reload()
            page.wait_for_function("() => started")
            seen=page.evaluate("() => ({boards:db.boards,keys:db.settings.hotkeys,quick:db.settings.quickBoardId})")
            assert seen["keys"]==KEYS and seen["quick"]==seen["boards"][0]["id"]
            assert len(seen["boards"][0]["notes"])==2
            assert not (errors_a or errors_b or dialogs_a or dialogs_b), (errors_a,errors_b,dialogs_a,dialogs_b)
            print("PASS: Ctrl+Shift+4 capture, doubled submit once, escaped note, backup/restore key override, "
                  "reused imported quick board, two notes on relaunch.")
        finally:
            browser.close()
            windows.close(); linux.close()


if __name__ == "__main__":
    cli=ArgumentParser(description=__doc__)
    cli.add_argument("ipc_smoke",type=Path)
    opt=cli.parse_args()
    render=runpy.run_path(str(ROOT/"tools/render_ui.py"))
    run(opt.ipc_smoke,render["build"]().decode("utf-8"))
