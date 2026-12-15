"""Use the integrated offline HTML; cover calendar real IndexedDB and native ACK order.

python tests/ui/planner.py [--screenshot /path/to/preview.png]
The CHROMIUM environment variable may specify the installed Chromium binary.
The native test simulates the transport; this is not an Android device test.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
APP = "https://localhost/index.html"
TEST_NOW = datetime(2026, 5, 7, 9, tzinfo=timezone.utc)
FIXTURE = {
    "boards": [{
        "id":"bsyn", "name":"Тестовая доска", "notes":[{"id":"nsyn","x":0,"y":0,"html":"заказ от07.05.26 дедлайн 08.05.26"}],
        "links":[],
    }],
    "boardLinks":[], "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,"showShapes":False},
}
MOCK = """fixture => {
  const log = [], pending = new Map();
  window.__testPlanner = {log, pending, manual:false};
  window.chrome ??= {};
  window.chrome.webview = {postMessage(raw) {
    const r = JSON.parse(raw);
    log.push(r);
    const reply = (ok, data) => queueMicrotask(() => window.__fnsReply(r.id, ok, data));
    if (r.cmd === 'load') return reply(true,fixture);
    if (r.cmd === 'save' && window.__testPlanner.manual) { pending.set(r.id,reply); return; }
    if (r.cmd === 'syncReminders') return reply(true,{available:!!window.__fnsAndroid,
      exact:!!window.__testPlanner.precise,canRequestExact:!!window.__fnsAndroid});
    return reply(true,null);
  }};
}"""


def setup(page, html):
    seen = []
    def offline(route):
        if route.request.url == APP:
            route.fulfill(status=200, body=html, content_type="text/html; charset=utf-8")
        else:
            seen.append(route.request.url)
            route.abort()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", offline)
    page.clock.install(time=TEST_NOW)
    page.goto(APP, wait_until="domcontentloaded")
    return errors, seen


def app_button(page, label):
    return page.locator("#fnsPlannerDialog").get_by_role("button", name=label, exact=True)


def no_overflow(page):
    bound = page.locator("#fnsPlannerDialog").bounding_box()
    assert bound is not None
    assert bound["width"] <= page.viewport_size["width"] and bound["x"] >= 0, bound
    assert page.locator("#fnsPlannerDialog").evaluate("(e) => e.scrollWidth <= e.clientWidth+1")


def indexeddb(browser, html, image):
    page = browser.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, timezone_id="UTC")
    errors, seen = setup(page, html)
    page.locator('#langBtns [data-lang="ru"]').click()
    if page.locator("#trainNo").is_visible():
        page.locator("#trainNo").click()
    # First-run state is real IndexedDB. Do not write synthetic data outside its test origin.
    page.locator("#planner-launch-hubBtns").click()
    expect(page.locator("#fnsPlannerDialog")).to_be_visible()
    no_overflow(page)
    expect(page.locator('[data-planner-day="2026-05-07"]')).to_have_attribute("aria-current","date")
    app_button(page,"＋ Добавить срок").click()
    page.locator("#planner-title-input").fill("Сверить новую доску")
    page.locator("#planner-date-input").fill("2026-05-08")
    app_button(page,"Сохранить").click()
    expect(page.get_by_text("Сверить новую доску", exact=True)).to_be_visible()
    expect(page.locator('[data-planner-day="2026-05-08"]')).to_have_attribute("aria-pressed","true")
    app_button(page,"⏳ Таймер").click()
    page.locator("#planner-title-input").fill("Проверить время")
    page.locator("#planner-minutes-input").fill("0")
    page.locator("#planner-seconds-input").fill("6")
    app_button(page,"Запустить").click()
    expect(page.locator(".planner-item-name").get_by_text("Проверить время", exact=True)).to_be_visible()
    expect(page.locator("[data-timer-due]")).to_contain_text("00:")
    page.clock.run_for(6150)
    expect(page.locator("[data-timer-due]")).to_have_text("Время вышло")
    expect(page.locator(".planner-toast")).to_contain_text("Проверить время")
    app_button(page,"⏰ Все сроки и будильники").click()
    expect(page.get_by_text("Сверить новую доску", exact=True)).to_be_visible()
    expect(page.locator(".planner-item-name").get_by_text("Проверить время", exact=True)).to_be_visible()
    page.reload(wait_until="domcontentloaded")
    page.clock.run_for(2400)
    if page.locator("#trainNo").is_visible():
        page.locator("#trainNo").click()
    page.locator("#planner-launch-hubBtns").click()
    app_button(page,"⏰ Все сроки и будильники").click()
    expect(page.get_by_text("Сверить новую доску", exact=True)).to_be_visible()
    expect(page.get_by_text("Проверить время", exact=True)).to_be_visible()
    expect(page.locator(".planner-toast")).to_have_count(0)
    no_overflow(page)
    if image:
        app_button(page,"📅 Календарь").click()
        page.locator('[data-planner-day="2026-05-08"]').click()
        page.screenshot(path=image)
    assert not errors, errors
    assert not seen, seen
    page.close()
    print("ok: 390px mobile layout, manual deadline, timer countdown + alert, IndexedDB restore and no duplicate alert")


def native_order(browser, html, image):
    page = browser.new_page(timezone_id="UTC")
    page.add_init_script("("+MOCK+")("+json.dumps(FIXTURE)+")")
    errors, seen = setup(page, html)
    page.locator('.bcard').click()
    page.locator('.note').click()
    badge = page.locator('#planner-launch-nfTop')
    expect(badge).to_have_text("📌 Сроки · 1")
    badge.click()
    expect(page.get_by_text("«дедлайн 08.05.26»", exact=True)).to_be_visible()
    expect(page.get_by_text("«от07.05.26»", exact=True)).to_have_count(0)
    if image:
        page.screenshot(path=image)
    app_button(page,"Дополнить").click()
    expect(page.locator("#planner-date-input")).to_have_value("2026-05-08")
    expect(page.locator("#planner-time-input")).to_have_value("")
    expect(page.locator("#planner-remind-input")).not_to_be_checked()
    page.locator("#planner-remind-input").check()
    page.evaluate("window.__testPlanner.manual = true")
    app_button(page,"Сохранить").click()
    expect(page.locator("#planner-announcement")).to_have_text("Сохранение…")
    versions = page.evaluate("window.__testPlanner.log")
    saved = [r for r in versions if r["cmd"] == "save"][-1]
    alarm = saved["data"]["planner"]["items"][0]
    assert alarm["boardId"] == "bsyn" and alarm["noteId"] == "nsyn", alarm
    assert alarm["date"] == "2026-05-08" and alarm["time"] is None and alarm["kind"] == "deadline", alarm
    assert alarm["dueAt"] == int(datetime(2026,5,8,9,tzinfo=timezone.utc).timestamp()*1000), alarm
    assert not any(r["cmd"] == "syncReminders" and r["data"] for r in versions), versions
    page.evaluate("""() => {
      const state=window.__testPlanner;
      state.manual=false;
      for (const cb of state.pending.values()) cb(true,null);
      state.pending.clear();
    }""")
    expect(page.locator("#planner-announcement")).to_have_text("Запись сохранена.")
    sent = page.evaluate("window.__testPlanner.log.filter(r=>r.cmd==='syncReminders'&&r.data.length).map(r=>r.data)")
    assert sent == [[{"id":alarm["id"],"dueAt":alarm["dueAt"]}]], sent
    expect(page.get_by_text("Найдено в заметке")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(page.locator("#fnsPlannerDialog")).not_to_be_visible()
    expect(page.locator("#noteFocus")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#noteFocus")).not_to_be_visible()
    assert not errors, errors
    assert not seen, seen
    page.close()
    print("ok: contextual deadline extraction, review before adding, native sync after ACK, note/calendar Escape and no network")


def android_back_and_precision(browser, html):
    page = browser.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, timezone_id="UTC")
    android_mock = MOCK.replace("window.chrome.webview =", "window.__fnsAndroid =")
    page.add_init_script("("+android_mock+")("+json.dumps(FIXTURE)+")")
    errors, seen = setup(page, html)
    page.locator("#planner-launch-hubBtns").click()
    exact = page.locator("#planner-exact-request")
    expect(exact).to_be_visible()
    calls = page.evaluate("window.__testPlanner.log.filter(r=>r.cmd==='openExactAlarmSettings')")
    assert len(calls) == 0, calls
    exact.click()
    calls = page.evaluate("window.__testPlanner.log.filter(r=>r.cmd==='openExactAlarmSettings')")
    assert len(calls) == 1, calls
    page.evaluate("window.__testPlanner.precise=true; window.__fnsEvent('focus')")
    expect(exact).to_be_hidden()
    expect(page.locator("#planner-native-hint")).to_contain_text("Точные сигналы разрешены")
    app_button(page,"＋ Добавить срок").click()
    expect(page.locator("#planner-date-input")).to_be_visible()
    assert page.evaluate("window.__fnsBackNative()") is True
    expect(page.locator("#planner-date-input")).to_have_count(0)
    assert page.evaluate("window.__fnsBackNative()") is True
    expect(page.locator("#fnsPlannerDialog")).not_to_be_visible()
    assert not errors, errors
    assert not seen, seen
    page.close()
    print("ok: Android bridge-shape simulation, exact settings only on click, refresh on focus and Back priority")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--screenshot")
    p.add_argument("--note-screenshot")
    options = p.parse_args()
    module = runpy.run_path(str(ROOT / "tools/render_ui.py"))
    html = module["build"]().decode()
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"),args=["--no-sandbox"])
        indexeddb(chromium,html,options.screenshot)
        native_order(chromium,html,options.note_screenshot)
        android_back_and_precision(chromium,html)
        chromium.close()


if __name__ == "__main__":
    main()
