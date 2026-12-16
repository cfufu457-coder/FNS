"""Clipboard/drop cases against the real offline notes renderer."""
from pathlib import Path
import base64, os, sys
from playwright.sync_api import sync_playwright
u='https://localhost/index.html'
html=Path(sys.argv[1] if len(sys.argv)>1 else 'assets/index.html').read_text()
pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
with sync_playwright() as pw:
    engine=pw.webkit if os.getenv('FNS_WEBKIT') else pw.chromium
    with engine.launch(executable_path=os.getenv('FNS_WEBKIT') or os.getenv('CHROMIUM')) as browser:
        p=browser.new_page(viewport={'width':1000,'height':750})
        p.set_default_timeout(10000)
        misses=[]
        def serve(r):
            if r.request.url==u:r.fulfill(content_type='text/html',body=html)
            elif r.request.resource_type=='image' and r.request.url.startswith('blob:https://localhost/'):
                # WebKit also reports same-origin, in-memory image decodes.
                r.continue_()
            else:misses.append(r.request.url);r.abort()
        p.route('**/*',serve)
        p.goto(u);p.wait_for_function('()=>started')
        p.evaluate("""()=>{db.settings.lang='ru';db.settings.cutsceneOn=false;db.settings.cfufixEnabled=false;
          db.settings.askTrain=false;db.settings.transition=false;
          document.querySelector('#langPick').classList.remove('show');applyLang();persistDb();
          const b={id:'photoBoard',name:'Фото',notes:[],links:[],created:Date.now(),updated:Date.now(),x:40,y:40};
          db.boards.push(b);enterBoard(b);addNote(8010,8040); }""")
        p.locator('#nfEditor').fill('До фотографии')
        # Real ClipboardEvent and drag File payloads under standard CSP.
        p.evaluate("""b64=>{
          const el=document.querySelector('#nfEditor');
          const file=()=>new File([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],'picture.png',{type:'image/png'});
          const input=new DataTransfer();input.items.add(file());input.setData('text/html','<img src="https://must-not-fetch.invalid/p.png">');
          el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:input}));
        }""",pixel)
        p.wait_for_function("()=>document.querySelectorAll('#nfEditor .doc-img').length===1")
        p.evaluate("""b64=>{
          const el=document.querySelector('#nfEditor'),dt=new DataTransfer();
          dt.items.add(new File([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],'drag.png',{type:'image/png'}));
          // A second drag can arrive before decoding the first has finished.
          for(let i=0;i<2;++i)el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
        }""",pixel)
        p.wait_for_function("()=>document.querySelectorAll('#nfEditor .doc-img').length===3")
        p.evaluate("""()=>{
          const el=document.querySelector('#nfEditor'),dt=new DataTransfer();
          dt.setData('text/uri-list','https://must-not-fetch.invalid/p.png');
          el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
          const plain=new DataTransfer();plain.setData('text/plain',' и обычный текст');
          focusEnd(el);
          el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:plain}));
        }""")
        assert p.locator('#nfEditor .doc-img').count()==3
        assert 'обычный текст' in p.locator('#nfEditor').inner_text()
        p.wait_for_function('()=>persisted===revision')
        p.reload()
        p.wait_for_function('()=>started&&db.boards.length===1')
        p.evaluate("()=>{enterBoard(db.boards[0]);openNoteFocus(db.boards[0].notes[0],true);}")
        assert p.locator('#nfEditor .doc-img img').count()==3
        assert 'До фотографии' in p.locator('#nfEditor').inner_text()
        assert 'обычный текст' in p.locator('#nfEditor').inner_text()
        assert not misses,misses
print('PASS: paste and two rapid raster drops, preserve ordinary text, no URL fetch, retained images and text after reload')
