"""Portable day pages and local-only guide settings using actual renderer + Rust IPC.

cargo build --locked --example ipc_smoke
CHROMIUM=/path/to/chromium python3 tests/ui/daily_backup.py target/debug/examples/ipc_smoke
Only the WebView transport and system file dialog are simulated. All workspace
files are written to test-owned temporary directories.
"""
from argparse import ArgumentParser
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from atlas_ui import open_settings
from cross_device import Device, tap
from smoke import APP, route_offline

ROOT = Path(__file__).resolve().parents[2]
DAY = "2026-12-15"
TIME = datetime(2026, 12, 15, 13, 30, tzinfo=timezone.utc)
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="


def day(title, text, photo=None, done=False):
    return {"title":title,"text":text,"image":photo,
            "checks":[{"id":"task","text":"Проверить список","done":done}]}


def state(title, body, person, occupied):
    days = {DAY: day(title, body, PNG if occupied else None, occupied)}
    return {"boards": [],"boardLinks":[],"days":days,
        "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,
            "cfufixEnabled":False,"cfufixSpeech":occupied,"cfufixTourDone":occupied,
            "cfufixLastVisitDay":"2026-12-14","cfufixLastVariant":int(occupied),
            "assistantProfile":{"name":person,"idle":PNG if occupied else None,"exit":None},
            "dailyMode":"day","glassTheme":occupied}}


def open_app(browser, html, host):
    mobile = host.kind == "android"
    ctx = browser.new_context(viewport={"width":390 if mobile else 1440,"height":844 if mobile else 920},
        timezone_id="Asia/Novosibirsk",locale="ru-RU",is_mobile=mobile,has_touch=mobile,service_workers="block")
    page = ctx.new_page()
    page.clock.set_fixed_time(TIME)
    host.bind(page)
    errors, dialogs = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
    page.route("**/*", lambda r: route_offline(r, html, None))
    page.goto(APP)
    page.wait_for_function("() => started && !document.body.inert")
    return page, errors, dialogs


def backup(page, host):
    if not page.locator("#themePanel").is_visible():
        open_settings(page)
    export = page.locator("#workspaceExport")
    export.scroll_into_view_if_needed()
    tap(page,"#workspaceExport")
    expect(page.locator("#workspaceTransferStatus")).to_contain_text("сохранена")
    return (host.root/"export.fns-backup.json").read_bytes()


def restore(page, data):
    if not page.locator("#themePanel").is_visible():
        open_settings(page)
    page.locator("#workspaceImport").scroll_into_view_if_needed()
    with page.expect_file_chooser() as picker:
        tap(page,"#workspaceImport")
    picker.value.set_files({"name":"FNS-2026-12-15.fns-backup.json","mimeType":"application/json","buffer":data})
    expect(page.locator("#workspaceTransferStatus")).to_contain_text("добавлена")
    page.wait_for_function("() => !importingTransfer && persisted===revision")


def run(exe, html):
    with sync_playwright() as pw, TemporaryDirectory(prefix="fns-day-pc-") as a, TemporaryDirectory(prefix="fns-day-mobile-") as b:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        pc, phone = Device(exe,a,"windows"), Device(exe,b,"android")
        source = state("Запись с компьютера","Проектировать чертёж","Взлёт",False)
        destination = state("Мой день","Осмотр и фотография","Локальный герой",True)
        source["days"][DAY]["alternates"] = [day("Черновик с компьютера","План подготовки")]
        source["days"]["2026-12-16"] = day("Другой день","Данные без конфликта",PNG,True)
        pc.seed(source); phone.seed(destination)
        try:
            page, errors_a, dialogs_a = open_app(browser,html,pc)
            portable = backup(page,pc)
            exported=json.loads(portable)
            assert exported["version"]==2
            assert not any(key.startswith("cfufix") or key=="assistantProfile" for key in exported["settings"])
            assert exported["days"]["2026-12-16"]["image"]==PNG
            page.context.close()
            page, errors_b, dialogs_b = open_app(browser,html,phone)
            page.evaluate("() => flushDb()")
            local_after_launch=phone.snapshot()["settings"]
            restore(page,portable)
            restore(page,portable)  # same day/variants must not keep accumulating copies
            saved=phone.snapshot()
            assert saved["settings"]==local_after_launch,saved["settings"]
            assert saved["settings"]["assistantProfile"]["name"]=="Локальный герой"
            assert saved["settings"]["cfufixSpeech"] is True
            stored=saved["days"][DAY]
            assert stored["title"]=="Мой день" and stored["image"]==PNG and stored["checks"][0]["done"]
            assert [v["title"] for v in stored["alternates"]]==["Запись с компьютера","Черновик с компьютера"],stored
            assert saved["days"]["2026-12-16"]["checks"][0]["done"]
            page.reload()
            page.wait_for_function("() => started")
            page.evaluate("d => window.fnsDaily.open(d)",DAY)
            expect(page.locator("#daily-title-input")).to_have_value("Мой день")
            page.locator("#daily-alternates > summary").click()
            page.locator(".daily-alternate > summary").first.click()
            expect(page.get_by_text("Проектировать чертёж",exact=True)).to_be_visible()
            assert not (errors_a or errors_b or dialogs_a or dialogs_b), (errors_a,errors_b,dialogs_a,dialogs_b)
            print("PASS: real Rust + renderer, desktop export → Android-layout import + repeat + relaunch; "
                  "day photos/checks/variants preserved, same-date copies deduplicated and visible; guide/visit/speech local.")
        finally:
            browser.close()
            pc.close();phone.close()


if __name__ == "__main__":
    cli=ArgumentParser(description=__doc__)
    cli.add_argument("ipc_smoke",type=Path)
    opt=cli.parse_args()
    render=runpy.run_path(str(ROOT/"tools/render_ui.py"))
    run(opt.ipc_smoke,render["build"]().decode("utf-8"))
