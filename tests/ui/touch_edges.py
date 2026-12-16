"""Pointer fidelity checks on a mobile Chromium WebView stand-in; no native Android claim.

python3 -m pip install playwright
# Install Chromium for Playwright or set CHROMIUM to a known headless build.
python3 tests/ui/touch_edges.py
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect


def touch(dev, event, *points):
    dev.send("Input.dispatchTouchEvent", {
        "type": event,
        "touchPoints": [{"x":x, "y":y, "id":i+1, "radiusX":2, "radiusY":2} for i,(x,y) in enumerate(points)]
    })


def coords(element):
    b=element.bounding_box()
    return int(b["x"]+b["width"]/2),int(b["y"]+b["height"]/2)


def main():
    html_path=Path(__file__).resolve().parents[2]/"assets/index.html"
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"))
        ctx=browser.new_context(viewport={"width":412,"height":915},has_touch=True,is_mobile=True)
        page=ctx.new_page()
        page.set_default_timeout(5000)
        page.add_init_script("""(() => {
          window.sent=[];
          window.__fnsAndroid={postMessage(raw){
            const q=JSON.parse(raw);
            sent.push(q);
            const empty={boards:[],boardLinks:[],settings:{lang:'ru',cutsceneOn:false,
              transition:false,askTrain:false,appOpacity:0}};
            queueMicrotask(()=>window.__fnsReply(q.id,true,q.cmd==='load'?empty:null));
          }};
        })();""")
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        url="https://localhost/index.html"
        html=html_path.read_text(encoding="utf-8")
        page.route("**/*", lambda route: route.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
                   if route.request.url==url else route.abort())
        page.goto(url)
        l=page.locator
        if page.evaluate("document.body.inert"):
            print("BOOT",errors,page.evaluate("document.getElementById(\u0027storageIssue\u0027)?.textContent"),page.evaluate("window.sent"))
        l("#themeBtnHub").tap()
        expect(l("#themePanel")).to_be_visible()
        assert page.evaluate("document.getElementById('bgGrad').style.opacity")=="1"
        assert not page.evaluate("sent.some(p=>['top','opacity'].includes(p.cmd))")
        assert page.evaluate("window.__fnsBackNative()")
        expect(l("#themePanel")).to_be_hidden()
        l("#newBoard").tap()
        l("#add").tap()
        expect(l("#noteFocus")).to_be_visible()
        expect(l("#nfEditor")).to_be_focused()
        l("#nfEditor").fill("Живой текст")
        assert page.evaluate("window.__fnsBackNative()")
        expect(l("#noteFocus")).to_be_hidden()
        dev=ctx.new_cdp_session(page)
        x,y=coords(l(".note .editor"))
        touch(dev,"touchStart",(x,y))
        # Two fingers starting while the other touches note text must zoom,
        # not trigger editing, a link, or unintended text selection.
        touch(dev,"touchStart",(x,y),(x+50,y+25))
        touch(dev,"touchMove",(x-35,y-30),(x+86,y+49))
        touch(dev,"touchEnd")
        expect(l("#noteFocus")).to_be_hidden()
        assert int(l("#zoomPct").inner_text()[:-1])>=200
        l("#resetV").tap()
        l(".note .editor").tap()
        expect(l("#nfEditor")).to_contain_text("Живой текст")
        assert page.evaluate("window.__fnsBackNative()")
        assert page.evaluate("window.__fnsBackNative()")
        expect(l("#hub")).to_be_visible()
        # Gallery cards are freely scrollable. Only the map allows spatial drag.
        l("#fmView").tap()
        expect(l("#fmView")).to_have_attribute("aria-pressed","true")
        tile=l(".bcard")
        old_x=tile.evaluate("e=> e.offsetLeft")
        x,y=coords(tile.locator(".bopen"))
        touch(dev,"touchStart",(x,y))
        page.wait_for_timeout(330)
        touch(dev,"touchMove",(x+48,y+41))
        touch(dev,"touchEnd")
        expect(l("#hub")).to_be_visible()
        assert tile.evaluate("e=>e.offsetLeft")>=old_x+40
        assert page.evaluate("window.__fnsBackNative()")
        expect(l("#fmView")).to_have_attribute("aria-pressed","false")
        assert not page.evaluate("window.__fnsBackNative()")
        page.evaluate("window.__fnsEvent('close')")
        assert page.evaluate("sent.at(-1).cmd")=="close"
        assert page.evaluate("sent.filter(p=>p.cmd==='save').at(-1).data.boards[0].notes[0].html")=="Живой текст"
        assert not errors,errors
        ctx.close()
        browser.close()
        print("PASS: touch on note, deliberate pinch, hub long-press drag, Android Back and exact saved edit")


if __name__=="__main__":
    main()
