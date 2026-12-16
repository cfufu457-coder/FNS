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
                "cfufixEnabled":False,"cfufixTourDone":True,"glassTheme":True}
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


def open_page(browser, platform, width):
    mobile = platform == "android"
    page = browser.new_page(viewport={"width":width, "height":780 if mobile else 820},
                            is_mobile=mobile,has_touch=mobile,locale="ru-RU")
    page.set_default_timeout(6000)
    page.route(re.compile(r"^https?://"), lambda r: r.fulfill(body=PAGE,content_type="text/html; charset=utf-8")
               if r.request.url==HOME else r.abort())
    init = START.replace("PLATFORM",json.dumps(platform)).replace("FIXTURE",json.dumps(FIXTURE))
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


def assert_clear(page, selectors):
    for selector in selectors:
        surface=page.locator(selector).first
        color,image=surface.evaluate("n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n).backgroundImage]")
        assert color in ("transparent","rgba(0, 0, 0, 0)"),(selector,color)
        assert image=="none",(selector,image[:100])


def alpha_at(page,x,y):
    # Measure output alpha, not just style properties; catches painted root
    # canvases and overlooked intermediate overlays. No imaging dependency.
    png=page.screenshot(clip={"x":x,"y":y,"width":2,"height":2},omit_background=True)
    return page.evaluate("""async src=>{
      const im=new Image();im.src=src;await im.decode();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(im,0,0);return ctx.getImageData(0,0,1,1).data[3]
    }""","data:image/png;base64,"+base64.b64encode(png).decode())


def run(browser,platform,width,engine):
    mobile=platform=="android"
    native="wallpaper" if mobile else "desktop"
    prefix=f"{engine}-{platform}-{width}-"
    page,errors=open_page(browser,platform,width)
    loc=page.locator
    try:
        # Legacy frosted panels do not opt users into window transparency.
        expect(loc("body")).to_have_attribute("data-fns-glass","true")
        assert not page.evaluate("packets.some(p=>p.cmd==='glass')")
        open_studio(page)
        loc("[data-theme-preset=glass]").click()
        expect(loc("html")).to_have_attribute("data-fns-window",native)
        expect(page.get_by_role("switch",name="Прозрачный фон")).to_be_checked()
        expect(page.get_by_role("slider",name="Заливка фона")).to_have_value("0")
        assert loc("#fnsThemeDialog input[type=range]").evaluate_all(
            "list=>list.length===6&&list.every(n=>n.labels.length===1&&n.labels[0].control===n)")
        assert loc("#fnsThemeDialog").evaluate("n=>n.scrollWidth<=n.clientWidth+1")
        shot(page,prefix+"studio")
        loc("#fnsTheme-opacity").focus()
        page.keyboard.press("End")
        expect(loc("#fnsTheme-opacity")).to_have_value("100")
        expect(loc("html")).to_have_attribute("data-fns-window","filled")
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data.enabled") is False
        loc("#fnsTheme-blur").focus()
        page.keyboard.press("End")
        expect(loc("#fnsTheme-blur")).to_have_value("32")
        loc("#fnsGlassPure").click()
        expect(loc("#fnsTheme-opacity")).to_have_value("0")
        expect(loc("#fnsTheme-panels")).to_have_value("0")
        expect(loc("#fnsTheme-blur")).to_have_value("32")
        if mobile:
            assert page.evaluate("window.__fnsBackNative()")
        else:
            page.keyboard.press("Escape")
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        expect(settings_launcher(page)).to_be_focused()
        assert not page.evaluate("document.documentElement.hasAttribute('data-fns-clear')")
        assert not page.evaluate("db.settings.designTheme")
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data.enabled") is False
        expect(loc("body")).to_have_attribute("data-fns-glass","true")

        open_studio(page)
        loc("#fnsGlassToggle").check()
        loc("#fnsTheme-blur").focus()
        page.keyboard.press("ArrowRight")
        loc("#fnsGlassPure").click()
        loc("#fnsThemeName").fill("Лёд")
        loc("#fnsThemeSaveProfile").click()
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        expect(settings_launcher(page)).to_be_focused()
        page.reload()
        expect(loc("html")).to_have_attribute("data-fns-window",native)
        expect(loc("body")).to_have_attribute("data-fns-glass","false")
        settings=page.evaluate("db.settings.designTheme")
        assert settings["active"]["glass"]=={"enabled":True,"opacity":0,"panels":0,"blur":17}
        assert settings["profiles"][0]["theme"]==settings["active"]
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data")=={"enabled":True,"blur":17}
        assert_clear(page,["html","body","#bgGrad","#hub","#hubScroll","#hubCards",".bcard",".atlas-preview","#fnsNavigator"])
        assert loc(".bcard").first.evaluate("n=>getComputedStyle(n).opacity")== "1"
        if engine=="chromium":
            alpha=alpha_at(page,width-26,625)
            assert alpha==0,("canvas is not transparent",alpha)
        if mobile:
            expect(loc("#fmBoards")).to_have_css("color","rgb(39, 29, 11)")
            expect(loc("#fmBoards")).to_have_css("background-color","rgb(255, 210, 126)")
        shot(page,prefix+"gallery",True)
        page.evaluate("window.__fnsEvent('blur')")
        if not mobile:
            assert page.evaluate("packets.filter(p=>p.cmd==='opacity').at(-1).data")==1
        page.evaluate("window.__fnsEvent('focus')")
        # Fixed phone sheets must escape the dock even with a blur filter.
        loc("#navToggle").click()
        expect(loc("#navPanel")).to_be_visible()
        assert loc("#navPanel").bounding_box()["height"]>100
        loc("#navSettings").click()
        loc("#atlasExtras summary").click()
        loc("#atlasnavNotes").click()
        expect(loc("#fnsNotes")).to_be_visible()
        assert_clear(page,["#fnsNotes",".fns-note-preview"])
        loc("#navToggle").click()
        loc("#navBoards").click()
        expect(loc("#hub")).to_be_visible()
        loc(".bopen").first.click()
        expect(loc("#wrap")).to_be_visible()
        assert_clear(page,["#wrap","#board","#toolbar","#zoomer","#bgGrad"])
        shot(page,prefix+"board",True)
        loc("#home").click()
        open_studio(page)
        loc("[data-theme-preset=paper]").click()
        expect(loc("#fnsGlassToggle")).not_to_be_checked()
        loc("#fnsThemeProfiles").select_option(label="Лёд")
        expect(loc("#fnsGlassToggle")).to_be_checked()
        loc("#fnsThemeExport").click()
        export=page.evaluate("packets.filter(p=>p.cmd==='export').at(-1).data.content.notes[0].html")
        assert '"blur":17' in export and '"panels":0' in export and "План на завтра" not in export
        loc("[data-theme-preset=paper]").click()
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        open_settings(page)
        expect(loc("#lbLang")).to_have_css("color","rgb(44, 34, 27)")
        expect(loc("#navPref-glassTheme")).to_be_hidden()
        shot(page,prefix+"settings")
        loc("#fnsThemeLaunch").click()
        loc("#fnsThemeCancel").click()
        loc(".bopen").first.click()
        expect(loc("#board .note").first).to_have_css("background-color","rgb(245, 227, 184)")
        expect(loc("#board .note .editor").first).to_have_css("color","rgb(19, 16, 32)")
        assert_clear(page,["#wrap"])
        shot(page,prefix+"paper")
        assert not errors,errors
        print("PASS",prefix,"settings, cancellation, profile, reload, glass, notes, board, Paper",flush=True)
    finally:
        if errors:print("PAGE ERRORS",errors,flush=True)
        page.close()


def transitions(browser,engine):
    page,errors=open_page(browser,"windows",1180)
    loc=page.locator
    try:
        open_studio(page)
        page.evaluate("window.holdGlass=true")
        loc("[data-theme-preset=glass]").click()
        expect(loc("html")).to_have_attribute("data-fns-window","pending")
        loc("#fnsThemeCancel").click()
        page.evaluate("window.holdGlass=false;for(const f of held.reverse())f();")
        assert not loc("html").get_attribute("data-fns-window")
        page.evaluate("window.nativeGlass=false")
        open_studio(page)
        loc("[data-theme-preset=glass]").click()
        expect(loc("html")).to_have_attribute("data-fns-window","local")
        expect(loc("#fnsGlassHint")).to_contain_text("внутри FNS")
        page.evaluate("window.nativeGlass=true;window.rejectGlass=2;window.__fnsEvent('glassChanged')")
        expect(loc("html")).to_have_attribute("data-fns-window","desktop")
        if engine=="chromium":
            page.emulate_media(forced_colors="active")
            page.wait_for_function("!document.documentElement.hasAttribute('data-fns-clear')")
            expect(loc("#fnsGlassHint")).to_contain_text("В системе")
            page.evaluate("window.__fnsEvent('blur')")
            assert page.evaluate("packets.filter(p=>p.cmd==='opacity').at(-1).data")==1
            page.evaluate("window.__fnsEvent('focus')")
            page.emulate_media(forced_colors="none")
            expect(loc("html")).to_have_attribute("data-fns-window","desktop")
        loc("#fnsThemeBackground input").set_input_files({"name":"sky.png","mimeType":"image/png","buffer":PNG})
        expect(loc("html")).to_have_attribute("data-fns-window","photo")
        assert page.evaluate("packets.filter(p=>p.cmd==='glass').at(-1).data.enabled") is False
        assert loc("#bgGrad").evaluate("n=>getComputedStyle(n).backgroundImage.includes('data:image/jpeg')")
        loc("#fnsThemeBackground button").last.click()
        expect(loc("html")).to_have_attribute("data-fns-window","desktop")
        page.evaluate("window.failSave=true")
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeStatus")).to_contain_text("Не удалось сохранить")
        assert not page.evaluate("'designTheme' in db.settings")
        page.evaluate("window.failSave=false")
        loc("#fnsThemeCancel").click()
        expect(loc("html")).not_to_have_attribute("data-fns-window","desktop")
        assert not errors,errors
        print("PASS",engine,"delayed native reply, fallback, recheck, photo, rollback",flush=True)
    finally:
        if errors:print("PAGE ERRORS",errors,flush=True)
        page.close()


def portable(browser,engine):
    # This profile uses real IndexedDB rather than the native mock.
    page,errors=open_page(browser,"web",980)
    loc=page.locator
    try:
        assert page.evaluate("fnsWin.platform")=="web"
        open_studio(page)
        loc("[data-theme-preset=glass]").click()
        expect(loc("html")).to_have_attribute("data-fns-window","web")
        loc("#fnsGlassPure").click()
        name=loc("#fnsThemeName")
        name.fill("Некорректное <имя>")
        expect(loc("#fnsThemeStatus")).to_contain_text("60")
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_visible()
        name.fill("А"*62)
        expect(name).to_have_value("А"*60)
        name.fill("Север")
        loc("#fnsThemeSaveProfile").click()
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        page.reload()
        expect(loc("html")).to_have_attribute("data-fns-window","web")
        assert_clear(page,["html","body","#bgGrad","#hub",".bcard"])
        active=page.evaluate("db.settings.designTheme.active")
        assert active["glass"]["panels"]==0 and active["name"]=="Север"
        assert page.evaluate("idbGet('db').then(v=>v.settings.designTheme.active)")==active
        open_studio(page)
        image=loc("#fnsThemeBackground input")
        image.set_input_files({"name":"broken.jpg","mimeType":"image/jpeg","buffer":PNG})
        expect(loc("#fnsThemeStatus")).to_contain_text("Не удалось")
        expect(loc("html")).to_have_attribute("data-fns-window","web")
        image.set_input_files({"name":"sky.png","mimeType":"image/png","buffer":PNG})
        expect(loc("html")).to_have_attribute("data-fns-window","photo")
        loc("#fnsTheme-overlay").fill("24")
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        page.reload()
        expect(loc("html")).to_have_attribute("data-fns-window","photo")
        assert page.evaluate("db.settings.designTheme.active.overlay")==24
        assert page.evaluate("db.settings.designTheme.active.background.startsWith('data:image/jpeg;base64,')")
        assert page.evaluate("db.settings.designTheme.profiles[0].theme.background") is None
        open_studio(page)
        upload=loc("#fnsThemeImport input")
        packet={"format":"fns.theme","version":1,"theme":dict(active,glass={"enabled":True,"blur":33})}
        def send():
            upload.set_input_files({"name":"FNS.txt","mimeType":"text/plain",
                "buffer":("FNS Theme\r\n"+json.dumps(packet,ensure_ascii=False)).encode()})
        send()
        expect(loc("#fnsThemeStatus")).to_contain_text("Не удалось")
        expect(loc("#fnsTheme-blur")).to_have_value("16")
        expected=active.copy()
        expected["glass"]=dict(active["glass"],panels=77,blur=7)
        expected["colors"]=dict(active["colors"],text=active["colors"]["panel"])
        packet["theme"]=expected
        send()
        expect(loc("#fnsTheme-blur")).to_have_value("7")
        expect(loc("#fnsTheme-panels")).to_have_value("77")
        expect(loc(".dt-warning")).to_be_visible()
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        expect(settings_launcher(page)).to_have_css("color","rgb(245, 246, 249)")
        page.reload()
        expect(loc("html")).to_have_attribute("data-fns-low-contrast","")
        assert page.evaluate("db.settings.designTheme.active")==expected
        open_studio(page)
        expect(loc("#fnsThemeClassic")).to_have_css("color","rgb(245, 246, 249)")
        loc("#fnsThemeClassic").click()
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        expect(loc("body")).to_have_attribute("data-fns-glass","true")
        assert not loc("html").get_attribute("data-fns-window")
        page.reload()
        expect(settings_launcher(page)).to_be_visible()
        assert page.evaluate("db.settings.designTheme.active") is None
        assert page.evaluate("db.settings.designTheme.profiles[0].theme")==active
        assert not errors,errors
        print("PASS",engine,"IndexedDB, local layers, theme import and contrast recovery",flush=True)
    finally:
        if errors:print("PAGE ERRORS",errors,flush=True)
        page.close()


def locale_matrix(browser,engine):
    page,errors=open_page(browser,"android",320)
    loc=page.locator
    try:
        labels={"ru":"Стекло","be":"Шкло","en":"Glass","de":"Glas",
                "fr":"Verre","zh":"玻璃","hi":"काँच","ja":"ガラス"}
        for language,label in labels.items():
            page.set_viewport_size({"width":320,"height":620})
            loc("#themeBtnHub").tap()
            loc(f"#langSeg [data-lang={language}]").tap()
            loc("#fnsThemeLaunch").tap()
            glass=page.get_by_role("button",name=label,exact=True)
            glass.tap()
            expect(loc("#fnsGlassToggle")).to_be_checked()
            expect(loc("html")).to_have_attribute("lang",language)
            expect(loc("html")).to_have_attribute("data-fns-window","wallpaper")
            for width,height in [(320,620),(390,844),(611,380),(844,390)]:
                page.set_viewport_size({"width":width,"height":height})
                fits=loc("#fnsThemeDialog").evaluate("""async d=>{
                    await document.fonts.ready;
                    return d.scrollWidth<=d.clientWidth+1&&d.scrollHeight>d.clientHeight
                      &&[...d.querySelectorAll('button:not([hidden]),input[type=range]')].every(b=>
                        b.getBoundingClientRect().width>=35&&b.getBoundingClientRect().height>=43);
                }""")
                assert fits,(language,width)
            loc("#fnsThemeCancel").tap()
            expect(loc("#fnsThemeDialog")).to_be_hidden()
            assert not page.evaluate("db.settings.designTheme")
        assert not errors,errors
        print("PASS",engine,"8 languages × 4 portrait and landscape viewports",flush=True)
    finally:
        if errors:print("PAGE ERRORS",errors,flush=True)
        page.close()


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
