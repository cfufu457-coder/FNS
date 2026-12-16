"""Launcher behavior, not a native browser rendering test."""
from pathlib import Path
import os,sys
from playwright.sync_api import expect, sync_playwright
from atlas_ui import open_tray
web='https://localhost/index.html'
html=Path(sys.argv[1] if len(sys.argv)>1 else 'assets/index.html').read_text()
init="""() => {
  window.__messages=[];
  const chrome = window.chrome || {};
  Object.defineProperty(chrome, 'webview', {value:{
     postMessage(raw) {
       const request=JSON.parse(raw);
       window.__messages.push(request);
       queueMicrotask(() => window.__fnsReply?.(request.id,true, request.cmd==='load'
         ? {boards:[],boardLinks:[],settings:{lang:'ru',cfufixEnabled:false,cutsceneOn:false,askTrain:false}}
         : request.cmd==='getAutostart' ? {supported:false,enabled:false} : null));
     }
  }});
  if (!window.chrome) window.chrome=chrome;
}"""
with sync_playwright() as pw:
    engine=pw.webkit if os.getenv('FNS_WEBKIT') else pw.chromium
    with engine.launch(executable_path=os.getenv('FNS_WEBKIT') or os.getenv('CHROMIUM')) as browser:
        native=browser.new_page(viewport={'width':1024,'height':750})
        misses=[]
        def serve(route):
            if route.request.url==web: route.fulfill(content_type='text/html',body=html)
            else: misses.append(route.request.url);route.abort()
        native.add_init_script(f"({init})();")
        native.route('**/*',serve)
        native.goto(web)
        native.wait_for_function('()=>started && window.fnsBrowser?.supported()')
        expect(native.locator("#atlasBrowser")).to_be_hidden()
        expect(native.get_by_role("button", name="Браузер", exact=True)).to_have_count(0)
        launch = native.locator("#navPanel #fnsOpenBrowser")
        open_tray(native)
        expect(native.get_by_role("button", name="Браузер", exact=True)).to_have_count(1)
        launch.click()
        expect(native.locator("#navPanel")).to_be_hidden()
        payload=native.evaluate("()=>window.__messages.filter(r=>r.cmd==='openBrowser')")
        assert len(payload)==1 and set(payload[0])=={'id','cmd'} and not misses,payload
        native.wait_for_timeout(500)
        assert native.evaluate("()=>window.fnsBrowser.open('https://discarded.invalid')") is True
        payload=native.evaluate("()=>window.__messages.filter(r=>r.cmd==='openBrowser')")
        assert len(payload)==2 and all(set(x)=={'id','cmd'} for x in payload) and not misses,payload
        # The gallery launcher is in the left tray. Keyboard activation
        # shares the same throttle and must not send a board or URL.
        native.wait_for_function("()=>!document.querySelector('#fnsOpenBrowser').disabled")
        open_tray(native)
        launch.press("Enter")
        expect(native.locator("#navPanel")).to_be_hidden()
        expect(native.locator("#navToggle")).to_be_focused()
        assert not native.evaluate("()=>window.fnsBrowser.open()")
        payload=native.evaluate("()=>window.__messages.filter(r=>r.cmd==='openBrowser')")
        assert len(payload)==3 and all(set(x)=={'id','cmd'} for x in payload) and not misses,payload
        for code,expected in [('ru','Браузер внутри FNS'),('fr','Navigateur intégré à FNS'),
                              ('de','Browser in FNS'),('en','Browser inside FNS')]:
            native.evaluate("code=>{document.documentElement.lang=code}",code)
            assert native.locator("#fnsOpenBrowser").get_attribute("title")==expected
        preview=browser.new_page()
        preview.route('**/*',serve)
        preview.goto(web)
        preview.wait_for_function("()=>!!window.fnsBrowser")
        assert not preview.evaluate("()=>window.fnsBrowser.supported()")
        assert preview.locator('#fnsOpenBrowser').count()==0
        assert not preview.locator('#atlasBrowser').is_visible()
        assert preview.evaluate('()=>window.fnsBrowser.open()') is False
print('PASS: keyboard/button launcher sends command only; no URL, data or network in the notes renderer')
