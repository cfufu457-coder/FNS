"""Renderer/CSP/IPC regression for FNS 2.3. Native dialogs and on-disk ACKs mocked."""
from pathlib import Path
import os,json
from playwright.sync_api import sync_playwright,expect
from atlas_ui import open_settings

HOME="https://localhost/index.html"
STATE={"boards":[{"id":"archive","name":"Архив","notes":[],"links":[],"x":40,"y":30}],
       "boardLinks":[],"settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,"cfufixEnabled":False}}
JS=r"""(() => {
  const state=FNS_STATE;
  window.packets=[];
  window.failSave=false;
  window.saveDelay=0;
  let saved=state;
  const bridge={postMessage(raw){
    const p=JSON.parse(raw);
    packets.push(p);
    if(p.cmd==='load') queueMicrotask(()=>window.__fnsReply(p.id,true,saved));
    else if(p.cmd==='save'){
      const fail=window.failSave&&p.data.boards.some(b=>b.notes.some(n=>n.text.startsWith('Сверить улику')));
      if(fail)window.failSave=false;
      setTimeout(()=>{
        if(!fail)saved=p.data;
        window.__fnsReply(p.id,!fail,fail?'Test disk write failure':null);
      },window.saveDelay);
    }else queueMicrotask(()=>window.__fnsReply(p.id,true,null));
  }};
  if(FNS_MOBILE)window.__fnsAndroid=bridge;
  else (window.chrome||={}).webview=bridge;
})();"""

def page_in(browser,html,mobile=False):
    context=browser.new_context(viewport={"width":393 if mobile else 1280,"height":873 if mobile else 840},
                                has_touch=mobile,is_mobile=mobile,locale="ru-RU")
    page=context.new_page()
    page.set_default_timeout(5000)
    page.route("**/*",lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
               if r.request.url==HOME else r.abort())
    page.add_init_script(JS.replace("FNS_STATE",json.dumps(STATE)).replace("FNS_MOBILE",str(mobile).lower()))
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto(HOME)
    expect(page.locator("#quickNoteHub")).to_have_text("Быстрая заметка")
    return context,page,errors

def desktop(browser,html):
    context,p,errors=page_in(browser,html)
    l=p.locator
    # App-local key and physical code; a single durable board pointer and one note across retry.
    p.keyboard.press("Control+Alt+n")
    expect(l("#fnsQuickNote")).to_be_visible()
    expect(l("#quickText")).to_be_focused()
    p.evaluate("window.failSave=true")
    l("#quickText").fill("Сверить улику\n<img src=x onerror=alert(1)>")
    l("#quickSave").click()
    expect(l("#quickStatus")).to_contain_text("Повтори сохранение")
    inbox=p.evaluate("db.settings.quickBoardId")
    note_id=p.evaluate("db.boards.find(b=>b.id===db.settings.quickBoardId).notes[0].id")
    assert inbox and note_id
    p.evaluate("window.saveDelay=800")
    l("#quickSave").click()
    expect(l("#quickSave")).to_be_disabled()
    expect(l("#fnsQuickNote")).to_be_hidden()
    assert p.evaluate("db.boards.find(b=>b.id===db.settings.quickBoardId).notes.length")==1
    assert p.evaluate("db.boards.find(b=>b.id===db.settings.quickBoardId).notes[0].id")==note_id
    expect(l("#quickToast")).to_contain_text("Быстрые заметки")
    l("#quickOpen").click()
    expect(l("#nfEditor")).to_contain_text("<img src=x onerror=alert(1)>")
    expect(l("#nfEditor img")).to_have_count(0)
    l("#nfEditor").focus()
    p.keyboard.press("Control+Alt+n")
    expect(l("#fnsQuickNote")).to_be_hidden()
    l("#nfBack").click()
    l("#home").click()
    open_settings(p)
    expect(l("#themePanel")).to_be_visible()
    l("#shortcut-quickNote").click()
    p.keyboard.press("Control+Alt+t")
    expect(l("#shortcutStatus")).to_contain_text("уже назначено")
    p.keyboard.press("Control+Shift+n")
    expect(l("#shortcutStatus")).to_contain_text("неподдерживаемая")
    p.keyboard.press("Control+Shift+4")
    expect(l("#shortcut-quickNote")).to_have_text("Ctrl + Shift + 4")
    expect(l("#shortcutStatus")).to_be_empty()
    p.keyboard.press("Escape")
    expect(l("#themePanel")).to_be_hidden()
    p.keyboard.press("Control+Alt+n")
    expect(l("#fnsQuickNote")).to_be_hidden()
    p.keyboard.press("Control+Shift+4")
    expect(l("#fnsQuickNote")).to_be_visible()
    p.keyboard.press("Escape")
    open_settings(p)
    l("#shortcut-quickNote").click()
    p.keyboard.press("Control+Alt+Shift+q")
    expect(l("#shortcut-quickNote")).to_have_text("Ctrl + Alt + Shift + Q")
    l("#shortcutOff-quickNote").click()
    expect(l("#shortcut-quickNote")).to_have_text("Отключено")
    p.keyboard.press("Escape")
    p.keyboard.press("Control+Alt+Shift+q")
    expect(l("#fnsQuickNote")).to_be_hidden()
    open_settings(p)
    l("#shortcutReset").click()
    expect(l("#shortcut-quickNote")).to_have_text("Ctrl + Alt + N")
    p.keyboard.press("Escape")
    p.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyN',ctrlKey:true,altKey:true,isComposing:true,bubbles:true}))")
    expect(l("#fnsQuickNote")).to_be_hidden()
    p.evaluate("""() => {const e=new KeyboardEvent('keydown',{code:'KeyN',ctrlKey:true,altKey:true,bubbles:true});
      e.getModifierState=k=>k==='AltGraph';window.dispatchEvent(e);}""")
    expect(l("#fnsQuickNote")).to_be_hidden()
    p.keyboard.press("Control+Alt+f")
    expect(l("#fnsNoteSearch")).to_be_focused()
    p.keyboard.press("Escape")
    p.keyboard.press("Control+Alt+b")
    expect(l("#wrap")).to_be_visible()
    expect(l("#logo")).to_contain_text("Доска")
    # Studio keeps the board toolbar clean; custom shortcuts still work on the canvas.
    expect(l("#quickNoteBoard")).to_be_hidden()
    p.keyboard.press("Control+Alt+n")
    expect(l("#fnsQuickNote")).to_be_visible()
    p.keyboard.press("Escape")
    assert not errors,errors
    print("PASS Windows renderer: safe key capture, two modifier choices, collision/reserved/enable/reset, retry without duplication, file-safe literal note")
    context.close()

def touchscreen(browser,html):
    context,p,errors=page_in(browser,html,True)
    l=p.locator
    l("#themeBtnHub").tap()
    if not l("#atlasExtras").evaluate("(el) => el.open"):
        l("#atlasExtras > summary").tap()
    l("#atlasQuick").tap()
    expect(l("#fnsQuickNote")).to_be_visible()
    rect=l("#fnsQuickNote").bounding_box()
    assert rect['x']>=0 and rect['width']<=393.5
    l("#quickText").fill("Первая строка\nВторая строка")
    assert p.evaluate("window.__fnsBackNative()")
    expect(l("#fnsQuickNote")).to_be_hidden()
    l("#themeBtnHub").tap()
    if not l("#atlasExtras").evaluate("(el) => el.open"):
        l("#atlasExtras > summary").tap()
    l("#atlasQuick").tap()
    expect(l("#quickText")).to_have_value("Первая строка\nВторая строка")
    l("#quickDestination").select_option("archive")
    l("#quickSave").tap()
    expect(l("#fnsQuickNote")).to_be_hidden()
    assert p.evaluate("db.boards.length===1 && db.boards[0].notes[0].text==='Первая строка\\nВторая строка'")
    expect(l("#quickToast")).to_contain_text("Архив")
    assert not errors,errors
    print("PASS Android renderer: real touchscreen open, Back retains draft, destination board write")
    context.close()

if __name__=="__main__":
    html=(Path(__file__).resolve().parents[2]/"assets/index.html").read_text(encoding="utf-8")
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"))
        try:
            desktop(browser,html)
            touchscreen(browser,html)
        finally:
            browser.close()
