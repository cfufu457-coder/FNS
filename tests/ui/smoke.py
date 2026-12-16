"""Offline smoke tests of FNS's shipped HTML. Requires Python 3.10+ and Playwright.

python -m pip install playwright
python -m playwright install --only-shell chromium
python tests/ui/smoke.py assets/index.html
cargo build --locked --example ipc_smoke
python tests/ui/smoke.py assets/index.html --host target/debug/examples/ipc_smoke
Use --transport linux or --transport windows with --host to choose how messages
are delivered; this does NOT launch either operating system's native WebView.
Use --legacy for the user's original Electron index.html (browser mode).
Optionally set CHROMIUM to a known Chromium binary. No existing profile is used.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path
import tempfile
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect
from atlas_ui import open_settings

APP = "https://localhost/index.html"
PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
LANGS = ["be", "en", "de", "fr", "zh", "hi", "ja", "ru"]


def route_offline(route, html, fonts):
    url = route.request.url
    if url == APP:
        route.fulfill(status=200, content_type="text/html; charset=utf-8", body=html)
    elif urlparse(url).hostname == "fonts.googleapis.com" and fonts:
        # Legacy page normally required Google Fonts. Use the same offline
        # typefaces as the desktop port so layout comparisons stay meaningful.
        route.fulfill(status=200, content_type="text/css", body=fonts)
    else:
        route.abort()


def drag(page, element, dx, dy, rx=0.5, ry=0.5):
    box = element.bounding_box()
    x = box["x"] + box["width"] * rx
    y = box["y"] + box["height"] * ry
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=4)
    page.mouse.up()


def stable(page):
    return page.evaluate(
        """() => [...document.querySelectorAll('.bcard')].map(e=>{
        const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height];
        })"""
    )


def log(msg):
    print("ok:", msg, flush=True)


def check_launch(page, legacy):
    vis = page.locator
    expect(vis("#langPick")).to_be_visible()
    expect(vis("#langBtns button")).to_have_count(8)
    page.keyboard.press("Escape")
    vis('#langBtns [data-lang="ru"]').click()
    if legacy or vis("#trainYes").is_visible():
        vis("#trainYes").click()
        assert vis(".guide-steps li").count() > 5
        vis("#guideClose").click()
    else:
        expect(vis("#fnsCfufixTour")).to_be_hidden()
        expect(vis("#atlasBlank")).to_be_visible()
    expect(vis("#hub")).to_be_visible()
    log("first run, language picker, initial board")
    open_settings(page)
    labels = set()
    for lang in LANGS:
        vis(f'#langSeg [data-lang="{lang}"]').click()
        expect(vis("html")).to_have_attribute("lang", lang)
        labels.add(vis("#newBoard").inner_text())
    assert len(labels) >= 7, labels
    if legacy:
        vis("#trainToggle").uncheck()
        vis("#cutsceneToggle").uncheck()
    else:
        expect(vis("#trainToggle, #trainTxt, #cutsceneToggle, #lbCutscene")).to_have_count(0)
    vis("#transToggle").uncheck()
    vis("#onTopToggle").check()
    if legacy:
        vis("#shapesToggle").uncheck()
        vis("#blobsToggle").uncheck()
        assert page.evaluate("document.body.classList.contains('no-blobs')")
        vis("#appOp").press("Home")
        assert vis("#bgGrad").evaluate("e => e.style.opacity") == "0"
        vis("#appOp").press("End")
    else:
        expect(vis("#appOp,#bgOp,#shapesToggle,#blobsToggle")).to_have_count(0)
        vis("#fnsWindowMaterial").select_option("frosted")
        expect(vis("html")).to_have_attribute("data-fns-material","frosted")
        vis("#fnsWindowMaterial").select_option("solid")
        expect(vis("html")).to_have_attribute("data-fns-material","solid")
    if legacy:
        vis("#swThread").click()
        vis("#cpH").press("Home")
        vis("#cpOk").click()
        page.mouse.click(15, 15)
    else:
        vis("#fnsThemeLaunch").click()
        expect(vis("#fnsThemeDialog")).to_be_visible()
        vis('[data-theme-color="thread"]').fill("#6a7cd2")
        assert page.evaluate("window.fnsDesign.thread()") == "#6a7cd2"
        page.keyboard.press("Escape")
        expect(vis("#fnsThemeDialog")).to_be_hidden()
        assert page.evaluate("window.fnsDesign.thread()") is None
    log("8 languages, settings switches, theme palette, window material")
    page.set_viewport_size({"width": 900, "height": 600})
    open_settings(page)
    panel = vis("#themePanel").bounding_box()
    if not legacy:
        assert panel["height"] + panel["y"] <= 600.5, panel
        vis("#blurToggle").uncheck()
        vis("#blurToggle").check()
        expect(vis("#blurToggle")).to_be_in_viewport()
    else:
        print("legacy settings bottom at 600px:", round(panel["height"] + panel["y"]))
    page.mouse.click(15, 15)
    page.set_viewport_size({"width": 1440, "height": 920})
    log("minimum-window settings reachability" if not legacy else "legacy layout measured")


def check_editor(page, legacy):
    vis = page.locator
    def tool(key, legacy_text):
        if legacy:
            return vis("#nfTools").get_by_text(legacy_text, exact=True)
        control = vis(f"#nfTools [data-fns-icon={key}]")
        if not control.is_visible() and vis("#nfMoreTools").count():
            vis("#nfMoreTools").click()
        return control
    vis("#newBoard").click()
    vis("#logo").fill("Дело «Север»")
    vis("#logo").press("Enter")
    vis("#add").click()
    expect(vis("#noteFocus")).to_be_visible()
    expect(vis(".nf-tpl")).to_have_count(9)
    if not legacy:
        vis("#atlasPaperToggle").click()
    vis(".nf-tpl").nth(1).click()
    vis("#nfLinesChk").uncheck()
    vis("#nfLinesChk").check()
    assert "repeating-linear-gradient" in vis("#nfPaper").evaluate("e=>e.style.backgroundImage")
    assert vis("#nfEditor").evaluate("e=>getComputedStyle(e).lineHeight") == "39px"
    editor = vis("#nfEditor")
    editor.fill("Улика № 1")
    editor.press("Control+a")
    was_bold = page.evaluate("document.queryCommandState('bold')")
    tool("bold", "B").click()
    assert page.evaluate("document.queryCommandState('bold')") != was_bold
    if not legacy:
        assert not was_bold
    editor.press("Control+End")
    if legacy:
        tool("mood", "😊").click()
    page.keyboard.insert_text("Новая строка 👩🏽‍💻")
    assert "Новая строка 👩🏽‍💻" in editor.inner_text()
    tool("todo", "☑").click()
    editor.locator(".todo-chk").first.click()
    expect(editor.locator(".todo-line.done")).to_have_count(1)
    editor.press("Control+End")
    with page.expect_file_chooser() as picker:
        tool("photo", "📷").click()
    picker.value.set_files({"name": "pixel.png", "mimeType": "image/png", "buffer": PIXEL})
    img = editor.locator(".doc-img img")
    expect(img).to_have_count(1)
    page.wait_for_function("document.querySelector('#nfEditor img')?.naturalWidth > 0")
    assert img.get_attribute("src").startswith("data:image/")
    editor.locator('button[data-act="right"]').click()
    expect(editor.locator(".doc-img.align-right")).to_have_count(1)
    editor.press("Control+End")
    page.keyboard.insert_text("После фото")
    assert "После фото" in editor.inner_text()
    vis("#nfBack").click()
    expect(vis(".note .editor")).to_contain_text("Улика")
    log("full-screen editor, 9 templates, lines, bold, typed Unicode, checklist, picture, typing after image")


def check_board(page, legacy):
    vis = page.locator
    note = vis(".note").first
    x = note.bounding_box()["x"]
    if legacy:
        drag(page, note.locator(".head"), -330, -100, 0.88)
    else:
        # The card color button now occupies the right end of the header.
        drag(page, note.locator(".stamp"), -330, -100)
    assert note.bounding_box()["x"] < x - 300
    width = note.bounding_box()["width"]
    drag(page, note.locator(".rs"), 40, 35)
    assert note.bounding_box()["width"] > width + 30
    note.locator(".flag").click()
    note.locator(".flag-palette button").nth(2).click()
    expect(note.locator(".flag.empty")).to_have_count(0)
    note.locator(".mins button").nth(1).click()
    for x in [30, 190]:
        note.locator(".editor").click(position={"x": x, "y": 45})
    expect(note.locator(".mark")).to_have_count(2)
    for i in [0, 1]:
        note.locator(".mark").nth(i).click()
    expect(note.locator(".mlines line")).to_have_count(1)
    note.locator(".mins button").nth(1).click()
    page.mouse.dblclick(985, 435)
    if legacy and not vis('#noteFocus').is_visible():
        print("legacy double-click incorrectly targeted #wrap; using + instead")
        vis("#add").click()
    vis("#nfEditor").fill("Свидетель")
    page.keyboard.press("Escape")
    expect(vis(".note")).to_have_count(2)
    vis("#link").click()
    for i in [0, 1]:
        vis(".note").nth(i).click()
    expect(vis("#lines line")).to_have_count(1)
    vis("#link").click()
    line = vis("#lines line")
    x = float(line.get_attribute("x2"))
    if legacy:
        drag(page, vis(".note .head").nth(1), 66, 30, 0.88)
    else:
        drag(page, vis(".note .stamp").nth(1), 66, 30)
    assert float(line.get_attribute("x2")) > x + 50
    vis("#search").fill("улИка")
    expect(vis(".note.found")).to_have_count(1)
    expect(vis(".note.dim")).to_have_count(1)
    vis("#search").press("Escape")
    expect(vis(".note.dim")).to_have_count(0)
    page.mouse.move(819, 319)
    page.mouse.wheel(0, -120)
    expect(vis("#zoomPct")).to_have_text("109%")
    vis("#resetV").click()
    expect(vis("#zoomPct")).to_have_text("100%")
    x = note.bounding_box()["x"]
    page.mouse.move(858, 702)
    page.mouse.down()
    page.mouse.move(900, 712, steps=4)
    page.mouse.up()
    assert note.bounding_box()["x"] > x + 35
    vis("#resetV").click()
    log("drag, resize, flag, pins, double-click, note threads, search, mouse zoom and pan")


def check_import(page, legacy, exported=None):
    vis = page.locator
    if exported is None:
        with page.expect_download() as downloaded:
            vis("#shareBtn").click()
        assert downloaded.value.suggested_filename.endswith(".fns.json")
        exported = json.loads(downloaded.value.path().read_text("utf-8"))
    bd = exported["board"]
    assert len(bd["links"]) == 1 and len(bd["notes"]) == 2
    assert "data:image/" in bd["notes"][0]["html"]
    assert "👩🏽‍💻" in bd["notes"][0]["html"]
    assert len(bd["notes"][0]["markLinks"]) == 1
    vis("#home").click()
    expect(vis(".bcard")).to_have_count(1)
    drag(page, vis(".bcard .bopen"), 343, 64)
    with page.expect_file_chooser() as chooser:
        vis("#importBtn").click()
    chooser.value.set_files({"name": "case.fns.json", "mimeType": "application/json",
                             "buffer": json.dumps(exported).encode()})
    expect(vis(".bcard")).to_have_count(2)
    rects = stable(page)
    x, y, w, h = rects[0]
    x2, y2, w2, h2 = rects[1]
    if not legacy:
        assert (x + w <= x2 or x2 + w2 <= x or y + h <= y2 or y2 + h2 <= y), rects
    vis("#linkBoards").click()
    vis(".bopen").nth(0).click()
    vis(".bopen").nth(1).click()
    expect(vis("#hubLines line")).to_have_count(1)
    vis("#linkBoards").click()
    x = float(vis("#hubLines line").get_attribute("x1"))
    drag(page, vis(".bopen").nth(0), 51, 28)
    assert float(vis("#hubLines line").get_attribute("x1")) > x + 45
    log("JSON export and import with photo/threads, board drag, hub links, live line updates")


def check_restore(page):
    vis = page.locator
    page.wait_for_timeout(650)  # exercise real debounced save and reload
    page.reload()
    expect(vis(".bcard")).to_have_count(2)
    expect(vis("#hubLines line")).to_have_count(1)
    expect(vis("#trainAsk")).to_be_hidden()
    expect(vis("#langPick")).to_be_hidden()
    expect(vis("#onTopToggle")).to_be_checked()
    vis(".bopen").nth(1).click()
    expect(vis(".note")).to_have_count(2)
    expect(vis("#lines line")).to_have_count(1)
    vis(".note .editor").first.click()
    expect(vis("#nfEditor .doc-img img")).to_have_count(1)
    expect(vis("#nfEditor .todo-line.done")).to_have_count(1)
    assert "После фото" in vis("#nfEditor").inner_text()
    assert "👩🏽‍💻" in vis("#nfEditor").inner_text()
    vis("#nfBack").click()
    delete = vis(".note").first.locator(".mins button").last
    delete.click()
    expect(vis(".note")).to_have_count(2)
    delete.click()
    expect(vis(".note")).to_have_count(1)
    expect(vis("#lines line")).to_have_count(0)
    vis("#home").click()
    vis(".bdel").nth(1).click()
    expect(vis(".bcard")).to_have_count(2)
    vis(".bdel").nth(1).click()
    expect(vis(".bcard")).to_have_count(1)
    expect(vis("#hubLines line")).to_have_count(0)
    log("persistence after reload, photo and checklist survival, confirmation on note/board deletion")


class RustHost:
    """Transport shim only. Every IPC request goes to the real Rust code.

    This exercises the shipped renderer, validation, migration, disk I/O, export
    and close handshake, not OS-level WebView or file-picker implementation.
    """
    def __init__(self, executable, tmp, kind):
        self.kind = kind
        self.root = Path(tmp)
        self.events = []
        self.process = subprocess.Popen(
            [str(executable.resolve()), str(self.root)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            text=True, encoding="utf-8"
        )

    def bind(self, page):
        page.expose_function("qaCall", self.send)
        stub = """
        (() => {
          const endpoint = {postMessage: raw => window.qaCall(raw).then(reply => {
            if (reply) window.__fnsReply(...reply);
          })};
          if (TYPE === 'windows') {
            window.chrome ||= {};
            window.chrome.webview = endpoint;
          } else {
            window.webkit = {messageHandlers: {fns: endpoint}};
          }
        })();
        """.replace("TYPE", json.dumps(self.kind))
        page.add_init_script(stub)

    def send(self, raw):
        request = json.loads(raw)
        self.process.stdin.write(raw + "\n")
        self.process.stdin.flush()
        result = json.loads(self.process.stdout.readline())
        self.events.append((request["cmd"], result["action"]))
        if result["action"] == "close":
            return None
        # Decode the reply as data; do not execute arbitrary test-process text.
        match = re.fullmatch(
            r'window\.__fnsReply\?\.\((\d+),(true|false),JSON\.parse\((.*)\)\);',
            result["js"], re.DOTALL
        )
        assert match and int(match[1]) == request["id"], result
        data = json.loads(json.loads(match[3]))
        return [int(match[1]), match[2] == "true", data]

    def close(self):
        self.process.stdin.close()
        assert self.process.wait(timeout=10) == 0


def check_native(page, host):
    """Check window-event callbacks and failure/retry using only the temp profile."""
    vis = page.locator
    assert page.evaluate("window.fnsWin.native")
    page.evaluate("window.__fnsEvent('blur')")
    expect(vis("body")).to_have_class(re.compile("win-inactive"))
    page.evaluate("window.__fnsEvent('focus')")
    expect(vis("body")).not_to_have_class(re.compile("win-inactive"))
    assert ("top", "pin") in host.events and ("opacity", "opacity") in host.events
    assert ("import", "queued") in host.events and ("export", "export") in host.events
    page.wait_for_function("persisted === revision")
    filename = host.root / "workspace.json"
    assert (host.root / "workspace.prev.json").is_file()
    before = filename.read_bytes()
    assert len(json.loads(before)["boards"]) == 1
    log("Rust import/export, save, reopen, backup; foreground and pin IPC")

    # Simulate another writer altering the on-disk database. This must not be
    # overwritten by a stale frontend, even if the user attempts to close.
    foreign = b'{"boards":[],"boardLinks":[],"settings":{"lang":"en"}}'
    filename.write_bytes(foreign)
    vis(".bcard h3").fill("Изменения не потеряны")
    vis(".bcard h3").press("Enter")
    page.evaluate("window.__fnsEvent('close')")
    expect(vis("#storageIssue")).to_be_visible()
    page.wait_for_function("!document.body.inert && !closing")
    page.wait_for_timeout(80)
    assert ("cancelClose", "cancel") in host.events
    assert ("close", "close") not in host.events
    assert filename.read_bytes() == foreign

    # Restore the baseline in this test directory and use the real Retry button.
    filename.write_bytes(before)
    vis("#storageIssue button").click()
    expect(vis("#storageIssue")).to_be_hidden()
    page.wait_for_function("persisted === revision")
    assert json.loads(filename.read_text("utf-8"))["boards"][0]["name"] == "Изменения не потеряны"
    log("concurrent edit protection, close cancelled and write retried")

    vis(".bopen").first.click()
    vis(".note .editor").first.click()
    vis("#nfEditor").fill("Последний символ: Ж")
    active_html = vis("#nfEditor").inner_html()
    assert "Последний символ: Ж" in active_html
    page.evaluate("window.__fnsEvent('close')")
    for _ in range(120):
        if ("close", "close") in host.events:
            break
        page.wait_for_timeout(20)
    assert host.events[-1] == ("close", "close")
    assert host.events[-2][0] == "save"
    saved = json.loads(filename.read_text("utf-8"))
    final_html = saved["boards"][0]["notes"][0]["html"]
    assert final_html == active_html, (final_html[:256], active_html[:256])
    assert page.evaluate("localStorage.length") == 0
    log("final keystroke flushed before close; no desktop data left in browser storage")


def run(browser, path, legacy, fonts, host=None):
    html = path.read_text("utf-8")
    print("input sha256:", hashlib.sha256(path.read_bytes()).hexdigest())
    context = browser.new_context(viewport={"width": 1440, "height": 920}, locale="ru-RU",
                                  service_workers="block")
    page = context.new_page()
    page.set_default_timeout(3900)
    page.route("**/*", lambda r: route_offline(r, html, fonts))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    def dialog(d):
        if not (host and d.type == "confirm"):
            errors.append(d.message)
        d.dismiss()
    page.on("dialog", dialog)
    if host:
        host.bind(page)
    try:
        page.goto(APP)
        check_launch(page, legacy)
        check_editor(page, legacy)
        check_board(page, legacy)
        exported = None
        if host:
            page.locator("#shareBtn").click()
            expect(page.locator("#shareBtn")).to_be_enabled()
            exported = json.loads((host.root / "export.fns.json").read_text("utf-8"))
        check_import(page, legacy, exported)
        check_restore(page)
        if host:
            check_native(page, host)
        assert not errors, errors
    finally:
        if errors:
            print("unexpected errors:", errors)
        context.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html", type=Path)
    cli.add_argument("--legacy", action="store_true")
    cli.add_argument("--fonts", type=Path)
    cli.add_argument("--host", type=Path)
    cli.add_argument("--transport", choices=["windows", "linux"], default="windows")
    args = cli.parse_args()
    if args.host and args.legacy:
        cli.error("--host requires the new renderer")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        try:
            with tempfile.TemporaryDirectory(prefix="fns-smoke-") as tmp:
                host = RustHost(args.host, tmp, args.transport) if args.host else None
                try:
                    fonts = args.fonts.read_text("utf-8") if args.fonts else None
                    run(browser, args.html, args.legacy, fonts, host)
                finally:
                    if host:
                        host.close()
        finally:
            browser.close()
    print("PASS:", "Rust IPC + disk" if args.host else "browser + IndexedDB", "(no native window)")
