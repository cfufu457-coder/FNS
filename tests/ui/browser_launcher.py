"""Launcher behavior, not a native browser rendering test."""
from pathlib import Path
import os,sys
from playwright.sync_api import sync_playwright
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
    with pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
        native=browser.new_page(viewport={'width':1024,'height':750})
        misses=[]
        def serve(route):
            if route.request.url==web: route.fulfill(content_type='text/html',body=html)
            else: misses.append(route.request.url);route.abort()
        native.add_init_script(f"({init})();")
        native.route('**/*',serve)
        native.goto(web)
        native.wait_for_function('()=>started && window.fnsBrowser?.supported()')
        native.locator('#navToggle').click()
        native.locator('#fnsOpenBrowser').click()
        payload=native.evaluate("()=>window.__messages.filter(r=>r.cmd==='openBrowser')")
        assert len(payload)==1 and set(payload[0])=={'id','cmd'} and not misses,payload
        native.wait_for_timeout(500)
        assert native.evaluate("()=>window.fnsBrowser.open('https://discarded.invalid')") is True
        payload=native.evaluate("()=>window.__messages.filter(r=>r.cmd==='openBrowser')")
        assert len(payload)==2 and all(set(x)=={'id','cmd'} for x in payload) and not misses,payload
        preview=browser.new_page()
        preview.route('**/*',serve)
        preview.goto(web)
        preview.wait_for_function("()=>!!window.fnsBrowser")
        assert not preview.evaluate("()=>window.fnsBrowser.supported()")
        assert preview.locator('#fnsOpenBrowser').count()==0
        assert preview.evaluate('()=>window.fnsBrowser.open()') is False
print('PASS: keyboard/button launcher sends command only; no URL, data or network in the notes renderer')
