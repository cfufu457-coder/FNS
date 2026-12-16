"""Runtime-neutral smoke for the exact shipped renderer with Android viewport.

This does not use a physical device or Android WebView. The layout, DOM and
pointer events run in Chromium. A local transport isolates app UI from OS
dialogs; native bridge/storage tests run independently.
"""
from pathlib import Path
import argparse
import base64
import hashlib
import json
import os
import re
from playwright.sync_api import sync_playwright, expect

HOME = "https://localhost/index.html"
WIDTH, HEIGHT = 393, 873
PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
STATE = r"""
(() => {
  const snapshot = '{"boards":[],"boardLinks":[],"settings":{"lang":"ru","transition":false,"askTrain":false,"cutsceneOn":false}}';
  window.qaSnapshot = JSON.parse(snapshot);
  window.qaPackets = [];
  window.__fnsAndroid = {postMessage(raw) {
    const {id, cmd, data} = JSON.parse(raw);
    window.qaPackets.push({id, cmd, data});
    let result = null;
    if (cmd === 'load') result = window.qaSnapshot;
    if (cmd === 'save') window.qaSnapshot = data;
    if (cmd === 'export') result = true;
    setTimeout(() => window.__fnsReply(id, true, result), 0);
  }};
})();
"""


def open_page(context, html):
    page = context.new_page()
    page.route("**/*", lambda route: route.fulfill(status=200, content_type="text/html; charset=utf-8",
                                                  body=html) if route.request.url == HOME else route.abort())
    page.add_init_script(STATE)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: (errors.append(d.message), d.dismiss()))
    page.goto(HOME)
    expect(page.locator("#newBoard")).to_be_visible()
    assert page.evaluate("window.fnsWin.platform") == "android"
    return page, errors


def tap(page, sel):
    page.locator(sel).tap(timeout=5000)


def font_settings(page, fonts):
    panel = page.locator("#themePanel")
    tap(page, "#themeBtnHub")
    expect(panel).to_be_visible()
    for button in ("#fontChoice", "#fontImport", "#fontInfo"):
        expect(page.locator(button)).to_have_count(1)
    target = page.locator("#fontChoice")
    values = target.locator("option").evaluate_all("els=>els.map(e=>e.value)")
    assert {"classic","modern","note-serif","note-sans","note-mono"} <= set(values), values
    target.select_option("modern")
    expect(page.locator("body")).to_have_attribute("data-note-font", "modern")
    woff2 = re.search(r'data:font/woff2;base64,([A-Za-z0-9+/=]+)',fonts).group(1)
    with page.expect_file_chooser() as picker:
        tap(page, "#fontLocal")
    picker.value.set_files({"name":"FNS-Fixture.woff2","mimeType":"font/woff2","buffer":base64.b64decode(woff2)})
    expect(page.locator("body")).to_have_attribute("data-note-font","custom")
    expect(target.locator('option[value="custom"]')).to_have_text("FNS-Fixture")
    assert page.evaluate("Array.from(document.fonts).some(f=>f.family.includes('FNS Custom')&&f.status==='loaded')")
    expect(page.locator("#onTopToggle")).to_be_hidden()
    with page.expect_file_chooser() as picker:
        tap(page, "#fontLocal")
    picker.value.set_files({"name":"bad.woff2","mimeType":"font/woff2","buffer":b"not a font fixture"})
    expect(page.locator("#fontInfo")).to_contain_text("Текущий шрифт не изменён")
    expect(page.locator("body")).to_have_attribute("data-note-font","custom")
    print("ok: bundled font selection and local WOFF2 load; no network")
    panel_height = panel.bounding_box()
    viewport_height = page.viewport_size["height"]
    assert panel_height["y"] + panel_height["height"] <= viewport_height + 1
    tap(page, "#fnsPhoneSettingsClose")
    expect(panel).to_be_hidden()


def touch_trace(page, points):
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":points[0]})
    for snapshot in points[1:]:
        cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":snapshot})
    cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    cdp.detach()


def mobile_workflow(page, shot_dir=None):
    v = page.locator
    assert page.evaluate("matchMedia('(pointer:coarse)').matches")
    buttons = v("#hubTop button:visible, #fnsNavigator > button:visible")
    for button in buttons.all():
        box = button.bounding_box()
        assert box and box["x"] >= 0 and box["x"]+box["width"] <= WIDTH+1 and box["height"]>=34, (box,button.inner_text())
    if shot_dir:
        page.screenshot(path=str(shot_dir/"FNS-Android-hub.png"), animations="disabled")
    tap(page, "#newBoard")
    tap(page, "#add")
    expect(v("#noteFocus")).to_be_visible()
    expect(v("#nfEditor")).to_be_editable()
    v("#nfEditor").fill("Свидетель вернётся завтра в 17:20")
    assert "Свидетель" in v("#nfEditor").inner_text()
    tap(page, '#nfDock [data-group=insert]')
    with page.expect_file_chooser() as picker:
        v("#nfTools").get_by_text("📷", exact=True).tap()
    picker.value.set_files({"name":"fixture.png","mimeType":"image/png","buffer":PIXEL})
    img = v("#nfEditor .doc-img img")
    expect(img).to_have_count(1)
    for i in range(90):
        if img.evaluate("el=>el.naturalWidth")>0:
            break
        page.wait_for_timeout(20)
    else:
        raise AssertionError("image did not decode")
    tap(page,"#nfFold")
    if shot_dir:
        page.screenshot(path=str(shot_dir/"FNS-Android-editor.png"), animations="disabled")
    assert page.evaluate("window.__fnsBackNative()") is True
    expect(v("#noteFocus")).to_be_hidden()
    expect(v(".note .editor")).to_contain_text("Свидетель")
    expect(v("#zoomPct")).to_have_text("100%")
    tap(page, "#zoomIn")
    expect(v("#zoomPct")).to_have_text("125%")
    tap(page, "#resetV")
    expect(v("#zoomPct")).to_have_text("100%")
    wrap = v("#wrap").bounding_box()
    sx, sy = 32, wrap["y"] + 75
    before = v(".note").first.bounding_box()
    touch_trace(page, [[{"x":sx+k,"y":sy+k/2,"id":1}] for k in (0,10,20,45)])
    after = v(".note").first.bounding_box()
    assert after["x"] >= before["x"] + 40, (before,after)
    sy = wrap["y"] + 80
    touch_trace(page, [[{"x":110-dx,"y":sy,"id":1},{"x":240+dx,"y":sy,"id":2}] for dx in (0,10,20,45)])
    assert int(v("#zoomPct").inner_text().removesuffix("%")) >= 150
    assert v(".note").count()==1
    tap(page, "#resetV")
    # Constrained viewport approximating landscape keyboard/inset pressure.
    page.set_viewport_size({"width":750,"height":393})
    tap(page,"#navToggle")
    tap(page, "#navSettings")
    layout = v("#themePanel").bounding_box()
    assert layout["y"] + layout["height"] <= 394, layout
    tap(page, "#fnsPhoneSettingsClose")
    page.set_viewport_size({"width":WIDTH,"height":HEIGHT})
    if shot_dir:
        page.screenshot(path=str(shot_dir/"FNS-Android-board.png"), animations="disabled")
    print("ok: narrow touch layout, taps, full-screen note, photo, pan, zoom")


def run(html_path, fonts_path, shots=None):
    html = html_path.read_text("utf-8")
    print("input sha256:", hashlib.sha256(html_path.read_bytes()).hexdigest())
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        ctx = browser.new_context(viewport={"width":WIDTH,"height":HEIGHT},is_mobile=True,
                                  has_touch=True,device_scale_factor=1,locale="ru-RU",
                                  service_workers="block")
        page, errors = open_page(ctx, html)
        try:
            if shots:
                shots.mkdir(exist_ok=True,parents=True)
            font_settings(page, fonts_path.read_text("utf-8"))
            mobile_workflow(page,shots)
            assert not errors,errors
        finally:
            ctx.close()
            browser.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html",type=Path)
    cli.add_argument("fonts",type=Path)
    cli.add_argument("--screenshots",type=Path)
    args = cli.parse_args()
    run(args.html,args.fonts,args.screenshots)
