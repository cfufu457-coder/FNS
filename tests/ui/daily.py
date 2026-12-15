"""Verify Today/Week + calendar day editor in the integrated offline renderer.

Run: CHROMIUM=/path/to/chromium python3 tests/ui/daily.py
The fixture belongs to the test and never reads a real workspace.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import runpy
import struct
import zlib

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
APP = "https://localhost/index.html"
TEST_NOW = datetime(2026, 7, 6, 21, 20, tzinfo=timezone.utc)
LOCAL_DATE = "2026-07-07"  # Asia/Bangkok
def demo_picture():
    """Tiny synthetic color study; no user image or external request."""
    w,h=160,86
    def chunk(key,payload):
        return struct.pack(">I",len(payload))+key+payload+struct.pack(">I",zlib.crc32(key+payload))
    rows=[]
    for y in range(h):
        row=bytearray([0])
        for x in range(w):
            moon=(x-119)**2+(y-25)**2 < 13**2
            ridge = y>54+(x%64-32)**2/115
            c=(232,194,249) if moon else ((76+y//2,40+y//4,123+y//2) if ridge else
                (57+x//4,29+y//2,107+x//5))
            row.extend(c)
        rows.append(row)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(
        b"IDAT",zlib.compress(b"".join(rows)))+chunk(b"IEND",b"")


def fixture():
    time_ms = int(TEST_NOW.timestamp()*1000)
    return {
        "boards":[{"id":"b1","name":"Рабочая доска","notes":[{"id":"n1","html":"Синтетическая заметка","x":0,"y":0}],"links":[]}],
        "boardLinks":[],
        "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,"showShapes":False,"onboardingDone":True},
        "planner":{"items":[
            {"id":"p-test-clock","kind":"timer","date":LOCAL_DATE,"time":"04:25","dueAt":time_ms+300_000,
             "label":"Проверка таймера","enabled":False,"boardId":None,"noteId":None,"done":False},
            {"id":"p-test-deadline","kind":"deadline","date":LOCAL_DATE,"time":"12:00","dueAt":time_ms+30_000_000,
             "label":"Подготовить чертёж","enabled":False,"boardId":"b1","noteId":"n1","done":False},
        ]},
        "days":{LOCAL_DATE:{"title":"Утренний план","text":"Тихое время для работы","image":None,
            "checks":[{"id":"dt-demo","text":"Проверить список","done":False}],
            "alternates":[{"title":"Черновой план","text":"Отдельная копия из архива","image":None,"checks":[]}]}}
    }


def open_today(page):
    btn = page.locator("#navToday")
    if not btn.is_visible():
        page.locator("#navToggle").click()
    btn.click()
    expect(page.locator("#fnsDailyDialog")).to_be_visible()


def run(browser,html,phone_image,week_image):
    page = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,timezone_id="Asia/Bangkok")
    errors, unexpected = [], []
    def offline(route):
        if route.request.url == APP:
            route.fulfill(status=200,body=html,content_type="text/html; charset=utf-8")
        else:
            unexpected.append(route.request.url)
            route.abort()
    page.route("**/*",offline)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.add_init_script("if (!localStorage.getItem('detectiveBoardsV2')) localStorage.setItem('detectiveBoardsV2', "+
        json.dumps(json.dumps(fixture(),ensure_ascii=False),ensure_ascii=False)+");")
    page.clock.install(time=TEST_NOW)
    page.goto(APP,wait_until="domcontentloaded")
    open_today(page)
    expect(page.locator("#daily-local-date")).to_contain_text("7 июля")
    expect(page.locator("#daily-local-clock")).to_contain_text("04:20")
    expect(page.locator("#daily-date-input")).to_have_value(LOCAL_DATE)
    expect(page.locator("#daily-timers")).to_contain_text("Проверка таймера")
    expect(page.locator("#daily-deadlines")).to_contain_text("Подготовить чертёж")
    expect(page.locator("#daily-title-input")).to_have_value("Утренний план")
    expect(page.locator("#daily-note-input")).to_have_value("Тихое время для работы")
    page.get_by_role("checkbox",name="Проверить список").check()
    expect(page.locator("#daily-check-total")).to_have_text("1 из 1 готово")
    page.locator("#daily-check-input").fill("Открыть чертёж")
    page.locator("#daily-check-add").click()
    expect(page.get_by_role("checkbox",name="Открыть чертёж")).not_to_be_checked()
    page.locator("#daily-title-input").fill("План на вторник")
    page.locator("#daily-note-input").fill("Проверить завтрашний заказ\nИ составить список")
    page.locator("#daily-image-input").set_input_files({"name":"demo.png","mimeType":"image/png","buffer":demo_picture()})
    expect(page.locator(".daily-cover")).to_have_count(1)
    assert page.locator(".daily-cover").get_attribute("src").startswith("data:image/jpeg;base64,")
    page.locator("#daily-alternates > summary").click()
    page.locator(".daily-alternate > summary").click()
    expect(page.get_by_text("Отдельная копия из архива")).to_be_visible()
    assert page.locator("#fnsDailyDialog").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
    if phone_image:
        page.locator("#fnsDailyDialog").evaluate("e => e.scrollTop=0")
        page.screenshot(path=phone_image)
    page.locator("#daily-week-mode").click()
    expect(page.locator(".daily-week-day")).to_have_count(7)
    expect(page.locator(".daily-week-day").first).to_have_attribute("data-daily-week-date","2026-07-06")
    expect(page.locator(".daily-week-day").last).to_have_attribute("data-daily-week-date","2026-07-12")
    expect(page.locator(f'[data-daily-week-date="{LOCAL_DATE}"]')).to_contain_text("План на вторник")
    if week_image:
        page.set_viewport_size({"width":1080,"height":760})
        page.locator("#fnsDailyDialog").evaluate("e => e.scrollTop=0")
        page.screenshot(path=week_image)
    page.evaluate("flushDb()")
    page.reload(wait_until="domcontentloaded")
    open_today(page)
    expect(page.locator("#daily-week-mode")).to_have_attribute("aria-pressed","true")
    page.locator(f'[data-daily-week-date="{LOCAL_DATE}"]').click()
    expect(page.locator("#daily-title-input")).to_have_value("План на вторник")
    expect(page.get_by_role("checkbox",name="Проверить список")).to_be_checked()
    expect(page.locator(".daily-cover")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#fnsDailyDialog")).not_to_be_visible()
    page.locator("#planner-launch-hubBtns").click()
    page.locator('[data-planner-day="2026-07-08"]').click()
    page.locator("#daily-calendar-card-open").click()
    expect(page.locator("#daily-date-input")).to_have_value("2026-07-08")
    page.locator("#daily-title-input").fill("Следующий день")
    assert page.evaluate("window.__fnsBackNative()") is True
    expect(page.locator("#fnsDailyDialog")).not_to_be_visible()
    expect(page.locator("#fnsPlannerDialog")).to_be_visible()
    expect(page.locator(".daily-calendar-card")).to_contain_text("Следующий день")
    page.keyboard.press("Escape")
    expect(page.locator("#fnsPlannerDialog")).not_to_be_visible()
    invalid = page.evaluate("""() => {
      const good={title:'a',text:'b',image:null,checks:[]};
      const bads=[
        {'2026-02-29':good},
        {'2026-01-01':{...good,image:'https://example.test/a.png'}},
        {'2026-01-01':{...good,checks:[{id:'a',text:'a',done:'yes'}]}},
        {'2026-01-01':{...good,title:'x'.repeat(121)}},
        {'2026-01-01':{...good,alternates:new Array(21).fill(good)}},
        {'2026-01-01':{...good,alternates:null}},
        {'2026-01-01':{...good,alternates:[{...good,alternates:[]}]}}
      ];
      return bads.map(b=>{try {window.fnsDaily.clean(b);return false;}catch{return true;}});
    }""")
    assert all(invalid), invalid
    expect(page.locator("#storageIssue")).to_have_count(0)
    assert not errors, errors
    assert not unexpected, unexpected
    page.close()
    print("ok: real offline IndexedDB and local clock/UTC boundary, live timers/deadlines, day title/text/picture/checklist, week and reload, alternates, calendar-card update/Android Back ordering, validation and no network")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phone-image")
    parser.add_argument("--week-image")
    args = parser.parse_args()
    html = runpy.run_path(str(ROOT/"tools/render_ui.py"))["build"](partial=True).decode()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"),args=["--no-sandbox"])
        run(browser,html,args.phone_image,args.week_image)
        browser.close()


if __name__ == "__main__":
    main()
