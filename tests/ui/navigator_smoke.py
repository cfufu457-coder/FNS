"""Cross-platform renderer test; native IPC and OS autostart are simulated.

Usage: CHROMIUM=/path/to/chrome python3 tests/ui/navigator_smoke.py
       after python3 tools/render_ui.py into assets/index.html.
"""
from pathlib import Path
import json
import os
import re
from playwright.sync_api import sync_playwright,expect


HOME="https://localhost/index.html"
FIXTURE={
    "boards":[
        {"id":"a","name":"Архив","notes":[
            {"id":"first","x":8000,"y":8050,"text":"Улика из сейфа","flag":"#ec4899","bg":"#ec4899"},
            *[{"id":f"more{i}","x":8300+i*10,"y":8200+i*5,"text":f"Карточка {i}"} for i in range(110)]
        ],"links":[["first","more0"]],"x":30,"y":25},
        {"id":"b","name":"Космос","notes":[
            {"id":"second","x":8100,"y":8170,"text":"Космическая станция"}
        ],"links":[],"x":35,"y":235}
    ],
    "boardLinks":[["a","b"]],
    "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,"cfufixEnabled":False,"cfufixTourDone":True}
}


def run(browser,html,platform):
    android=platform=="android"
    ctx=browser.new_context(viewport={"width":412 if android else 1380,"height":884},
                            has_touch=android,is_mobile=android,locale="ru-RU")
    page=ctx.new_page()
    page.set_default_timeout(5000)
    page.route("**/*",lambda req:req.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
               if req.request.url==HOME else req.abort())
    init="""(() => {
      const fixture=FNS_FIXTURE;
      const transport={
        postMessage(raw) {
          const packet=JSON.parse(raw);
          window.testPackets.push(packet);
          let out=null;
          if(packet.cmd==='load')out=fixture;
          else if(packet.cmd==='getAutostart')out={supported:true,enabled:window.testAutostart};
          else if(packet.cmd==='setAutostart')out={supported:true,enabled:window.testAutostart=packet.data};
          queueMicrotask(()=>window.__fnsReply(packet.id,true,out));
        }
      };
      window.testAutostart=false;
      window.testPackets=[];
      if(FNS_PLATFORM==='android')window.__fnsAndroid=transport;
      else (window.chrome ||= {}).webview=transport;
    })();""".replace("FNS_FIXTURE",json.dumps(FIXTURE)).replace("FNS_PLATFORM",json.dumps(platform))
    page.add_init_script(init)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto(HOME)
    loc=page.locator
    expect(loc("#navToggle")).to_be_visible()
    expect(loc("body")).to_have_attribute("data-fns-glass","false")
    if android:
        loc("#navToggle").tap()
    else:
        loc("#navToggle").focus()
        page.keyboard.press("Enter")
    expect(loc("#navExtraActions #navNotes")).to_be_visible()
    loc("#navSettings").click()
    expect(loc("#themePanel")).to_be_visible()
    expect(loc("#themePanel #atlasExtras")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(loc("#themePanel")).to_be_hidden()
    if not loc("#navPanel").is_visible():
        if android:
            loc("#navToggle").tap()
        else:
            loc("#navToggle").press("Enter")
    loc("#navExtraActions #navNotes").click()
    expect(loc(".fns-note-preview")).to_have_count(100)
    expect(loc("#notesMore")).to_be_visible()
    loc("#notesMore").click()
    expect(loc(".fns-note-preview")).to_have_count(112)
    first=loc('.fns-note-preview[data-note-id="first"]')
    expect(first).to_contain_text("Улика из сейфа")
    assert first.evaluate("el=>el.style.getPropertyValue('--note-mark')")=="#ec4899"
    first.click()
    expect(loc("#noteFocus")).to_be_visible()
    expect(loc("#nfEditor")).to_contain_text("Улика из сейфа")
    loc("#nfEditor").fill("Оригинал отредактирован из индекса")
    loc("#nfBack").click()
    expect(first).to_contain_text("Оригинал отредактирован из индекса")
    assert page.evaluate("db.boards[0].notes.length") == 111
    assert page.evaluate("db.boards[0].links[0][0]") == "first"
    loc("#fnsNoteSearch").fill("космос")
    expect(loc(".fns-note-preview")).to_have_count(1)
    expect(loc(".fns-note-preview")).to_contain_text("Космическая станция")
    loc("#fnsNoteSearch").fill("ничего")
    expect(loc("#fnsNotesFeedback")).to_have_text("Ничего не найдено.")
    if android:
        assert page.evaluate("window.__fnsBackNative()")
        expect(loc("#fnsNotes")).to_be_hidden()
        expect(loc("#hub")).to_be_visible()
    else:
        page.keyboard.press("Escape")
        expect(loc("#fnsNotes")).to_be_hidden()
        expect(loc("#hub")).to_be_visible()
    assert page.evaluate("window.fnsNavigator.open('today')")
    expect(loc("#fnsDailyDialog")).to_be_visible()
    assert page.evaluate("window.fnsNavigator.open('calendar')")
    expect(loc("#fnsDailyDialog")).to_be_hidden()
    expect(loc("#fnsPlannerDialog")).to_be_visible()
    assert page.evaluate("window.fnsNavigator.open('boards')")
    expect(loc("#fnsPlannerDialog")).to_be_hidden()
    loc("#navToggle").click()
    if not android:
        loc("#navPin").click()
        expect(loc("body")).to_have_class(re.compile("fns-nav-pinned"))
        expect(loc("#navPanel")).to_be_visible()
        loc("#navPin").click()
        expect(loc("#navPanel")).to_be_hidden()
        loc("#navToggle").click()
    loc("#navSettings").click()
    expect(loc("#themePanel")).to_be_visible()
    loc("#atlasSettings > summary").click()
    loc("#fnsWindowMaterial").select_option("frosted")
    expect(loc("html")).to_have_attribute("data-fns-material","frosted")
    loc("#navPref-showToday").uncheck()
    loc("#navPref-showCalendar").uncheck()
    expect(loc("#planner-launch-hubBtns")).to_be_hidden()
    assert page.evaluate("window.fnsNavigator.open('today')") is False
    assert page.evaluate("window.fnsNavigator.open('calendar')") is False
    assert page.evaluate("db.boardLinks[0][0]") == "a"
    assert page.evaluate("db.boards[0].notes[0].text") == "Оригинал отредактирован из индекса"
    if android:
        expect(loc("#navAutoStartRow")).to_be_hidden()
    elif page.evaluate("typeof fnsWin.getAutostart==='function'"):
        expect(loc("#navAutoStart")).to_be_visible()
        assert not page.evaluate("testPackets.some(q=>q.cmd==='setAutostart')")
        loc("#navAutoStart").check()
        assert page.evaluate("testAutostart")
        expect(loc("#navAutoStart")).to_be_checked()
        assert page.evaluate("!Object.hasOwn(db.settings,'autostart')")
    loc("#navPref-showNotes").uncheck()
    assert page.evaluate("window.fnsNavigator.open('notes')") is False
    expect(loc("#fnsNotes")).to_be_hidden()
    loc("#navPref-showNotes").check()
    assert page.evaluate("window.fnsNavigator.open('notes')")
    expect(loc("#fnsNotes")).to_be_visible()
    assert not errors,errors
    print("PASS:",platform,"grouping, paging, original note edit, preserve links, search, Back, toggle extra sections/theme")
    ctx.close()


if __name__=="__main__":
    html=(Path(__file__).resolve().parents[2]/"assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"))
        try:
            for platform in ["android","windows"]:
                run(browser,html,platform)
        finally:
            browser.close()
