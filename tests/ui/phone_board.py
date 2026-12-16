"""FNS Android board interactions, exercised with Chromium touch and no real data."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from touch_edges import coords, touch


def run(browser, width):
    ctx = browser.new_context(viewport={"width":width, "height":774},has_touch=True,is_mobile=True)
    p = ctx.new_page()
    p.set_default_timeout(3000)
    errors = []
    p.on("pageerror",lambda e: errors.append(str(e)))
    html = (Path(__file__).resolve().parents[2]/"assets/index.html").read_text()
    url = "https://localhost/index.html"
    p.route("**/*",lambda route: route.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
            if route.request.url == url else route.abort())
    p.add_init_script("""(() => {
      window.saves=[];
      const empty={boards:[],boardLinks:[],settings:{lang:'ru',cutsceneOn:false,
        cfufixEnabled:false,cfufixSpeech:false,transition:false,askTrain:false}};
      window.__fnsAndroid={postMessage(raw){
        const q=JSON.parse(raw);
        if(q.cmd==='save')saves.push(q.data);
        queueMicrotask(()=>window.__fnsReply(q.id,true,q.cmd==='load'?empty:null));
      }};
    })();""")
    p.goto(url)
    l=p.locator
    expect(l('body')).not_to_have_attribute('inert','')
    p.evaluate('document.getElementById("newBoard").click()')
    l('#phoneBlank button').tap()
    expect(l('#noteFocus')).to_be_visible()
    l('#nfEditor').fill("На вокзале")
    p.evaluate("closeNoteFocus(true)")
    expect(l('#phoneBlank')).to_be_hidden()
    expect(l('.note .editor')).to_contain_text('На вокзале')
    expect(l('#zoomPct')).to_have_text('100%')
    assert l('#zoomer').bounding_box()['width'] < width
    saved=p.evaluate('[state.notes[0].x,state.notes[0].y]')
    p.set_viewport_size({'width':774,'height':width})
    p.evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
    x,y=coords(l('.note .editor'))
    assert abs(x-387)<8 and l('#wrap').bounding_box()['y'] < y < width,(x,y)
    assert p.evaluate('[state.notes[0].x,state.notes[0].y]')==saved
    p.set_viewport_size({'width':width,'height':774})
    p.evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
    dev=ctx.new_cdp_session(p)
    def swipe(target,dx,dy):
        x,y=coords(l(target))
        touch(dev,"touchStart",(x,y))
        touch(dev,"touchMove",(x+dx,y+dy))
        touch(dev,"touchEnd")
        p.wait_for_timeout(40)
    def pose():
        return p.evaluate('[panX,panY,state.notes[0].x,state.notes[0].y]')
    before=pose()
    swipe('.note .editor',32,44)
    after=pose()
    assert after[:2]==[before[0]+32,before[1]+44] and after[2:]==before[2:],(before,after)
    expect(l('#noteFocus')).to_be_hidden()
    swipe('.note .head',-23,-36)
    moved=pose()
    assert moved[:2]==after[:2] and all(abs(x-y)<1 for x,y in zip(moved[2:],[after[2]-23,after[3]-36])),(after,moved)
    l('#phoneFit').tap()
    l('.note .flag').tap()
    sheet=l('#phoneNoteSheet')
    expect(sheet).to_be_visible()
    l('#phoneNoteSheet .sheetColors button').nth(3).tap()
    assert p.evaluate("state.notes[0].flag")=='#f59e0b'
    assert p.evaluate("state.notes[0].bg") is None
    assert p.evaluate("Object.hasOwn(state.notes[0],'cardColor') && state.notes[0].cardColor===null")
    l('.phoneOptions').tap()
    l('#phoneNoteSheet .sheetColors button').last.tap()
    assert p.evaluate("state.notes[0].flag") is None
    assert p.evaluate("state.notes[0].bg") is None
    l('.phoneOptions').tap()
    assert p.evaluate('window.__fnsBackNative()')
    expect(sheet).to_be_hidden()
    l('.phoneOptions').tap()
    sheet.get_by_text("Метки",exact=True).tap()
    l('.note .editor').tap()
    expect(l('.mark')).to_have_count(1)
    l('.phoneOptions').tap()
    x,y=coords(l('.mark'))
    touch(dev,'touchStart',(x,y))
    p.wait_for_timeout(650)
    touch(dev,'touchEnd')
    expect(l('.mark')).to_have_count(0)
    l('.note .editor').tap()
    expect(l('#nfEditor')).to_contain_text('На вокзале')
    p.evaluate("closeNoteFocus(true);addNote(state.notes[0].x+280,state.notes[0].y+320);closeNoteFocus(true)")
    l('#phoneFit').tap()
    for note in l('.note').all():
        r=note.bounding_box()
        assert 0<r['x'] and r['x']+r['width']<=width
        assert r['y']>l('#wrap').bounding_box()['y'] and r['y']+r['height']<l('#zoomer').bounding_box()['y']
    p.evaluate("linkBtn.click()")
    x,y=coords(l('.note').first)
    touch(dev,'touchStart',(x,y))
    touch(dev,'touchStart',(x,y),(x+50,y+25))
    touch(dev,'touchMove',(x-15,y-20),(x+65,y+45))
    touch(dev,'touchEnd')
    assert p.evaluate('linkFrom===null && !state.links.length')
    l('#phoneFit').tap()
    for card in l('.note').all():card.tap()
    assert p.evaluate('state.links.length')==1
    p.evaluate("linkBtn.click()")
    l('.phoneOptions').first.tap()
    disconnect=sheet.get_by_text("Разорвать связь")
    disconnect.tap()
    assert p.evaluate('state.links.length')==1
    disconnect.tap()
    assert p.evaluate('state.links.length')==0
    l('.phoneOptions').first.tap()
    l('.sheetDelete').tap()
    expect(l('.note')).to_have_count(2)
    l('.sheetDelete').tap()
    expect(l('.note')).to_have_count(1)
    p.evaluate("flushDb()")
    assert p.evaluate("saves.length && saves.at(-1).boards[0].notes.length===1 && saves.at(-1).boards[0].notes[0].id===state.notes[0].id")
    assert not errors,errors
    ctx.close()
    print(f"PASS {width}px: rotation, card swipe, grip, sheet, colors, Back, pins, fit, pinch, link, unlink, confirmed delete and save")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"),args=['--disable-gpu'])
        for width in (320,390,430):run(browser,width)
        browser.close()

