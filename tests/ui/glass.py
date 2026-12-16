"""Glass: exercise actual settings, appearance studio, gallery and board.

CHROMIUM=/path/to/chrome python3 tests/ui/glass.py
WEBKIT=/path/to/pw_run.sh python3 tests/ui/glass.py
Set FNS_GLASS_SHOTS to a directory for optional screenshots. Real renderer;
the WebView bridge is simulated, so OS compositor support is not tested here.
"""
import base64
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from atlas_ui import open_settings

HOME = "https://localhost/index.html"
PAGE = (Path(__file__).resolve().parents[2] / "assets/index.html").read_bytes()
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAIAAAAPE8H1AAAAF0lEQVR4nGNMCdBgYGBgYGBgYoAB/CwAKqgA5sSP7nEAAAAASUVORK5CYII=")
FIXTURE = {
    "boards": [
        {"id":"a","name":"Наброски","x":40,"y":40,"notes":[
            {"id":"a1","x":7940,"y":7880,"text":"План на завтра","html":"План на завтра"}],"links":[]},
        {"id":"b","name":"Календарь","x":340,"y":60,"notes":[],"links":[]},
        {"id":"c","name":"Референсы","x":640,"y":40,"notes":[],"links":[]}
    ],
    "boardLinks":[["a","b"]],
    "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,
                "cfufixEnabled":False,"cfufixTourDone":True,"glassTheme":True,
                "appOpacity":21,"bgOpacity":32,"showShapes":False,"showBlobs":False}
}
START = """(() => {
  const platform=PLATFORM;
  if(platform==='web'){localStorage.setItem('detectiveBoardsV2',JSON.stringify(FIXTURE));return;}
  window.packets=[];window.rejectGlass=0;
  window.holdGlass=false; window.held=[];
  window.nativeGlass=true;window.failSave=false;
  const transport={postMessage(raw){
    const p=JSON.parse(raw);
    window.packets.push(p);
    let out=null;
    if(p.cmd==='load')out=JSON.parse(localStorage.getItem('mock')||'null')||FIXTURE;
    if(p.cmd==='save'){
      if(window.failSave)return false;
      localStorage.setItem('mock',JSON.stringify(p.data));
    }
    if(p.cmd==='glass'){
      if(window.rejectGlass>0){window.rejectGlass--;return false;}
      out={supported:window.nativeGlass,enabled:window.nativeGlass&&p.data.enabled,blur:false};
      if(window.holdGlass){window.held.push(()=>window.__fnsReply(p.id,true,out));return;}
    }
    queueMicrotask(()=>window.__fnsReply(p.id,true,out));
  }};
  if(platform==='android')window.__fnsAndroid=transport;
  else if(platform==='linux')window.webkit={messageHandlers:{fns:transport}};
  else (window.chrome||={}).webview=transport;
})();"""


def open_page(browser, platform, width, fixture=None):
    mobile = platform == "android"
    page = browser.new_page(viewport={"width":width, "height":780 if mobile else 820},
                            is_mobile=mobile,has_touch=mobile,locale="ru-RU")
    page.set_default_timeout(6000)
    page.route(re.compile(r"^https?://"), lambda r: r.fulfill(body=PAGE,content_type="text/html; charset=utf-8")
               if r.request.url==HOME else r.abort())
    init = START.replace("PLATFORM",json.dumps(platform)).replace("FIXTURE",json.dumps(FIXTURE if fixture is None else fixture))
    page.add_init_script(init)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(HOME)
    expect(page.locator("#navToggle")).to_be_visible()
    return page, errors


def shot(page, name, transparent=False):
    if folder := os.environ.get("FNS_GLASS_SHOTS"):
        target = Path(folder)
        target.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(target/(name+".png")),omit_background=transparent)


def settings_launcher(page):
    return page.locator("#themeBtnHub" if page.locator("body.fns-phone").count() else "#navToggle")


def open_studio(page):
    open_settings(page)
    page.locator("#fnsThemeLaunch").click()
    expect(page.locator("#fnsThemeDialog")).to_be_visible()



def surface(page):
    return page.locator("#fnsWindowMaterial")


def choose(page, value):
    if not surface(page).is_visible():
        open_settings(page)
    surface(page).select_option(value)
    expect(page.locator("html")).to_have_attribute("data-fns-material", value)


def no_old_controls(page):
    expect(page.locator("#appOp,#bgOp,#shapesToggle,#blobsToggle,#navPref-glassTheme")).to_have_count(0)


def run(browser,platform,width,engine):
    mobile=platform=="android"
    native="wallpaper" if mobile else "desktop"
    prefix=f"{engine}-{platform}-{width}-"
    page,errors=open_page(browser,platform,width)
    loc=page.locator
    try:
        # Legacy Classic panel glass is remembered but does not silently let
        # an updated program look through to a desktop.
        expect(loc("html")).to_have_attribute("data-fns-material","frosted")
        expect(loc("html")).to_have_attribute("data-fns-window","local")
        assert not page.evaluate("packets.some(p=>p.cmd==='glass')")
        no_old_controls(page)
        open_settings(page)
        expect(surface(page)).to_have_value("frosted")
        assert surface(page).evaluate("n=>n.labels.length===1 && n.labels[0].htmlFor===n.id")
        choose(page,"solid")
        expect(loc("html")).not_to_have_attribute("data-fns-clear","")
        choose(page,"frosted")
        expect(loc("html")).to_have_attribute("data-fns-window",native)
        expect(loc("html")).to_have_attribute("data-fns-native-transparent","")
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data")=={"enabled":True,"blur":18}
        page.evaluate("flushDb()")
        assert page.evaluate("db.settings.windowMaterialBackdrop") is True
        old=page.evaluate("makeWorkspace().settings")
        assert old["appOpacity"]==21 and old["bgOpacity"]==32
        assert old["showShapes"] is False and old["showBlobs"] is False
        assert old["windowMaterial"]=="frosted" and "windowMaterialBackdrop" not in old
        shot(page,prefix+"frosted-settings")
        page.reload()
        expect(loc("html")).to_have_attribute("data-fns-window",native)
        assert loc(".bcard").first.evaluate("n=>getComputedStyle(n).opacity")=="1"
        if not mobile:
            before=len(page.evaluate("packets"))
            page.evaluate("db.settings.alwaysOnTop=true;persistDb();window.__fnsEvent('blur')")
            expect(loc("body")).to_have_class(re.compile("win-inactive"))
            expect(loc("#blurOverlay")).to_have_css("visibility","visible")
            page.wait_for_function("() => persisted===revision")
            assert any(q["cmd"]=="save" for q in page.evaluate("packets")[before:])
            assert all(q["data"]==1 for q in page.evaluate("packets") if q["cmd"]=="opacity")
            assert loc("#bgGrad").evaluate("n=>getComputedStyle(n).opacity")=="1"
            page.evaluate("window.__fnsEvent('focus')")
            expect(loc("body")).not_to_have_class(re.compile("win-inactive"))
        open_studio(page)
        expect(loc("#fnsGlassToggle,#fnsGlassPure,#fnsGlassControls,#fnsTheme-opacity,#fnsTheme-panels,#fnsTheme-blur,[data-theme-preset=glass]")).to_have_count(0)
        expect(loc("#fnsThemeDialog input[type=range]")).to_have_count(3)
        assert loc("#fnsThemeDialog input[type=range]").evaluate_all(
            "list=>list.every(n=>n.labels.length===1&&n.labels[0].control===n)")
        loc("[data-theme-preset=paper]").click()
        expect(loc("html")).to_have_attribute("data-fns-material","frosted")
        loc("#fnsThemeCancel").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        assert not page.evaluate("db.settings.designTheme")
        assert not errors,errors
        print("PASS",prefix,"single material, raw legacy preserved, explicit local consent, full opacity, palette controls unchanged",flush=True)
    finally:
        if errors:print("PAGE ERRORS",errors,flush=True)
        page.context.close()


def transitions(browser,engine):
    page,errors=open_page(browser,"windows",1050)
    root=page.locator("html")
    try:
        choose(page,"solid")
        page.evaluate("window.holdGlass=true")
        choose(page,"frosted")
        expect(root).to_have_attribute("data-fns-window","pending")
        choose(page,"solid")
        page.evaluate("window.holdGlass=false; for(const f of held.splice(0).reverse())f()")
        expect(root).not_to_have_attribute("data-fns-native-transparent","")
        assert not root.get_attribute("data-fns-window")
        page.evaluate("window.rejectGlass=1;window.nativeGlass=false")
        choose(page,"frosted")
        expect(root).to_have_attribute("data-fns-window","local")
        expect(root).not_to_have_attribute("data-fns-native-transparent","")
        page.evaluate("window.nativeGlass=true;window.__fnsEvent('glassChanged')")
        expect(root).to_have_attribute("data-fns-window","desktop")
        page.evaluate("""() => {
          document.documentElement.setAttribute('data-fns-wallpaper','');
          document.dispatchEvent(new Event('fns-wallpaper-change'));
        }""")
        expect(root).to_have_attribute("data-fns-window","photo")
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data")=={"enabled":False,"blur":0}
        page.evaluate("""() => {
          document.documentElement.removeAttribute('data-fns-wallpaper');
          document.dispatchEvent(new Event('fns-wallpaper-change'));
        }""")
        if engine=="chromium":
            page.emulate_media(forced_colors="active")
            expect(root).to_have_attribute("data-fns-flat","")
            expect(root).not_to_have_attribute("data-fns-clear","")
            expect(root).to_have_attribute("data-fns-material","frosted")
            expect(root).not_to_have_attribute("data-fns-native-transparent","")
            page.emulate_media(forced_colors="none")
            expect(root).to_have_attribute("data-fns-window","desktop")
        assert not errors,errors
        print("PASS",engine,"delayed ACK, native fallback/retry, wallpaper priority, and forced-colors",flush=True)
    finally:
        page.context.close()


def portable(browser,engine):
    empty={"boards":[],"boardLinks":[],"settings":{"lang":"ru","transition":False,"cfufixEnabled":False}}
    page,errors=open_page(browser,"web",980,empty)
    try:
        payload={"app":"FNS","format":"fns-workspace","version":1,"boards":[],"boardLinks":[],
            "settings":{"lang":"ru","appOpacity":18,"bgOpacity":33,"showShapes":False,"showBlobs":False,
                        "glassTheme":True,"windowMaterial":"solid","windowMaterialBackdrop":True}}
        page.evaluate("async data=>importBoards(new File([JSON.stringify(data)],'import.fns-backup.json'))",payload)
        expect(page.locator("html")).to_have_attribute("data-fns-material","solid")
        assert page.evaluate("db.settings.appOpacity===18 && db.settings.glassTheme===true")
        assert page.evaluate("!Object.hasOwn(db.settings,'windowMaterialBackdrop')")
        choose(page,"frosted")
        page.evaluate("flushDb()")
        page.reload()
        expect(page.locator("html")).to_have_attribute("data-fns-window","web")
        assert page.evaluate("idbGet('db').then(v=>v.settings.windowMaterial)")=="frosted"

        open_studio(page)
        value=page.evaluate("fnsThemeCore.presets.glass")
        value["glass"]={"enabled":True,"opacity":100,"panels":77,"blur":7}
        packet={"format":"fns.theme","version":1,"theme":value}
        upload=page.locator("#fnsThemeImport input")
        upload.set_input_files({"name":"старый.fns-theme","mimeType":"application/json","buffer":json.dumps(packet).encode()})
        expect(page.locator("html")).to_have_attribute("data-fns-window","web")
        page.locator("#fnsThemeApply").click()
        expect(page.locator("#fnsThemeDialog")).to_be_hidden()
        assert page.evaluate("db.settings.designTheme.active.glass")==value["glass"]
        assert not errors,errors
    finally:
        page.context.close()

    restored={**FIXTURE,"settings":{**FIXTURE["settings"],"windowMaterial":"frosted"}}
    page,errors=open_page(browser,"windows",980,restored)
    try:
        expect(page.locator("html")).to_have_attribute("data-fns-window","local")
        assert not page.evaluate("packets.some(p=>p.cmd==='glass')")
        assert not errors,errors
    finally:
        page.context.close()
    print("PASS",engine,"legacy backup and theme compatibility, non-portable consent, new device local-only frost, IndexedDB restore",flush=True)


def locale_matrix(browser,engine):
    page,errors=open_page(browser,"android",320)
    loc=page.locator
    try:
        open_settings(page)
        labels=set()
        for language in ("ru","be","en","de","fr","zh","hi","ja"):
            loc(f"#langSeg [data-lang={language}]").tap()
            expect(loc("html")).to_have_attribute("lang",language)
            labels.add(loc("#fnsMaterialLabel").text_content())
            assert surface(page).evaluate("n=>n.options.length===2&&[...n.options].every(o=>o.textContent.trim())")
            for width,height in [(320,620),(390,844),(611,380),(844,390)]:
                page.set_viewport_size({"width":width,"height":height})
                assert surface(page).bounding_box()["width"]>80, (width,language)
        assert len(labels)==8 and not errors,(labels,errors)
        print("PASS",engine,"localized material across portrait and landscape",flush=True)
    finally:
        page.context.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        engine="webkit" if os.environ.get("WEBKIT") else "chromium"
        browser=getattr(pw,engine).launch(executable_path=os.environ.get(engine.upper()),headless=True)
        try:
            run(browser,"linux" if engine=="webkit" else "windows",1280,engine)
            run(browser,"android",320,engine)
            transitions(browser,engine)
            portable(browser,engine)
            locale_matrix(browser,engine)
        finally:
            browser.close()
