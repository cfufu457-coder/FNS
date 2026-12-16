"""Offline Android renderer contract, including browser photo transfer on close.

The route serves only the local document. Neither an Android device nor web
content is used. The mock intentionally delays the native one-shot reply.
Run with: CHROMIUM=/path/to/chromium python3 tests/ui/browser_handoff.py
"""
import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

HOME = "https://appassets.androidplatform.net/index.html"
HTML = Path(sys.argv[1] if len(sys.argv) > 1 else "assets/index.html").read_text()
INIT = r"""
const qa = window.qa = {
  db: {boards: [], boardLinks: [], settings: {
    lang:'ru', transition:false, cutsceneOn:false, askTrain:false, cfufixEnabled:false
  }},
  drafts: [], calls: [], waiting: [], reads: 0, ack: [], colors: []
};
const canvas = document.createElement('canvas');
canvas.width=canvas.height=6;
canvas.getContext('2d').fillRect(0,0,6,6);
qa.jpeg=canvas.toDataURL('image/jpeg');
Object.defineProperty(navigator,'clipboard',{value:{read:async()=>{qa.reads++;return [];}}});
window.__fnsAndroid = {
  setBrowserAppearance(...colors){ qa.colors.push(colors); },
  readBrowserNotes(){ return JSON.stringify(qa.drafts); },
  ackBrowserNotes(raw){
    const ids=JSON.parse(raw);
    const saved=qa.db.boards.flatMap(b=>b.notes.map(n=>n.id));
    if(!ids.every(id=>saved.includes('fns-browser-'+id)))throw Error('ACK before save');
    qa.ack.push(...ids);qa.drafts=qa.drafts.filter(row=>!ids.includes(row.id));return true;
  },
  postMessage(raw) {
    const {id,cmd,data}=JSON.parse(raw);
    qa.calls.push({id,cmd,data});
    if(cmd==='readBrowserPhoto'){qa.waiting.push(id);return;}
    if(cmd==='close')return;
    if(cmd==='save')qa.db=data;
    const value=cmd==='load'?JSON.parse(JSON.stringify(qa.db)):null;
    queueMicrotask(()=>window.__fnsReply(id,true,value));
  }
};
qa.photo=uri=>window.__fnsReply(qa.waiting.shift(),true,uri);
qa.saved=()=>qa.db.boards[0].notes[0].html.match(/<img /g)?.length||0;
"""


def run(browser):
    context = browser.new_context(viewport={"width": 393, "height": 873},
                                  is_mobile=True, has_touch=True, service_workers="block")
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []

    def serve(route):
        if route.request.url == HOME:
            route.fulfill(content_type="text/html; charset=utf-8", body=HTML)
        elif (route.request.resource_type == "image" and
              route.request.url.startswith("blob:https://appassets.androidplatform.net/")):
            # WebKit surfaces the local object URL, unlike Chromium.
            route.continue_()
        else:
            errors.append(route.request.url)
            route.abort()

    page.route("**/*", serve)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: (errors.append(dialog.message), dialog.dismiss()))
    page.add_init_script(INIT)
    page.goto(HOME)
    page.wait_for_function("()=>started && window.fnsWin.platform==='android'")
    page.locator("#fmBrowser").tap()
    assert page.evaluate("""()=>{
      const opens=qa.calls.filter(c=>c.cmd==='openBrowser');
      return opens.length===1 && opens[0].data===undefined &&
        qa.colors.length===1 && qa.colors[0].length===3 &&
        qa.colors[0].every(c=>c==='' || /^#[0-9a-f]{6}$/i.test(c));
    }""")
    page.evaluate("""()=>{
      // A late browser reply during a drag must not replace its target.
      hubScroll.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse',button:0,pointerId:42}));
      qa.drafts.push({id:'aaaa0000-aaaa-4aaa-8aaa-aaaaaaaaaaaa',text:'Заметка <b>из браузера</b>'});
      window.__fnsEvent('browserNote'); window.__fnsEvent('browserNote');
    }""")
    page.wait_for_function("()=>qa.ack.length===1 && !qa.drafts.length")
    assert page.evaluate("!!hubPan && document.querySelectorAll('#hubCards .bcard').length===0")
    page.evaluate("""()=>{
      hubScroll.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'mouse',pointerId:42}));
    }""")
    expect(page.locator("#hubCards .bcard")).to_have_count(1)
    page.evaluate("()=>{enterBoard(db.boards[0]);openNoteFocus(db.boards[0].notes[0],true);}")
    expect(page.locator("#nfEditor")).to_contain_text("Заметка <b>из браузера</b>")
    page.locator('#nfDock [data-group="insert"]').tap()
    paste = page.get_by_role("button", name="Вставить фото", exact=True)
    paste.tap()
    paste.tap()
    assert page.evaluate("qa.waiting.length") == 1, "Double-tap read the native photo twice"
    assert page.evaluate("pendingJobs.size") >= 1, "Close can race a one-shot transfer"
    page.evaluate("()=>qa.photo(qa.jpeg)")
    page.wait_for_function("()=>qa.saved()===1 && !pendingJobs.size")
    assert page.evaluate("qa.reads") == 0

    # An invalid private handoff must not silently insert a different,
    # possibly unrelated photo from the system clipboard.
    paste.tap()
    page.evaluate("()=>qa.photo('data:image/jpeg;base64,bm90LWFuLWltYWdl')")
    expect(page.locator("#fnsPhotoStatus")).to_contain_text("Не удалось вставить")
    assert page.evaluate("qa.reads") == 0
    paste.tap()
    page.evaluate("()=>qa.photo(null)")
    page.wait_for_function("()=>qa.reads===1 && !pendingJobs.size")
    assert page.evaluate("""()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const message=rect('fnsPhotoStatus');
      return message.height>0 && message.bottom<=rect('nfTools').top;
    }"""), "Paste status obscures the mobile toolbar"

    # Closing normally while a good transfer is pending must persist it.
    paste.tap()
    page.evaluate("()=>window.__fnsEvent('close')")
    assert page.evaluate("closing && !qa.calls.some(c=>c.cmd==='close')")
    page.evaluate("()=>qa.photo(qa.jpeg)")
    page.wait_for_function("()=>qa.calls.some(c=>c.cmd==='close')")
    assert page.evaluate("qa.saved()") == 2
    assert page.evaluate("qa.db.boards[0].notes.length") == 1
    assert not errors, errors
    context.close()


with sync_playwright() as pw:
    engine = pw.webkit if os.getenv("FNS_WEBKIT") else pw.chromium
    with engine.launch(executable_path=os.getenv("FNS_WEBKIT") or os.getenv("CHROMIUM")) as browser:
        run(browser)
print("PASS: browser launch, note save/ACK, double-tap, private image handoff, safe close")

