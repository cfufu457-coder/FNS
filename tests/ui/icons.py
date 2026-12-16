"""Offline inspection of FNS Line in the actual desktop and Android renderer.
Run CHROMIUM=... python3 tests/ui/icons.py. No native device or website is used.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
URL = 'https://localhost/index.html'
LANGS = ('ru','be','en','de','fr','zh','hi','ja')
PAYLOAD = "Планы 📝📌 [[link]] • 火🔥"
BRIDGE = r"""mobile => {
  const snapshot = {boards:[],boardLinks:[],settings:{
    lang:'ru',transition:false,askTrain:false,cutsceneOn:false,cfufixEnabled:false,cfufixTourDone:true
  }};
  const host={postMessage(raw){
    const {id,cmd,data}=JSON.parse(raw);
    if(cmd==='save')window.saved=data;
    queueMicrotask(()=>window.__fnsReply(id,true,cmd==='load'?snapshot:null));
  }};
  if(mobile)window.__fnsAndroid=host;
  else (window.chrome||={}).webview=host;
}"""
CHECK_ICONS = r"""async () => {
  const errors = [], art = window.fnsIcons;
  for (const key of art.names) {
    const url=art.url(key).slice(5,-2);
    if(!/^data:image\/svg\+xml,/.test(url))errors.push(key+' nonlocal source');
    const glyph=art.node(key);
    document.body.append(glyph);
    const mask=getComputedStyle(glyph,'::before').maskImage;
    if(!mask.includes('data:image/svg+xml'))errors.push(key+' mask missing');
    glyph.remove();
    const image=new Image(48,48);
    image.src=url;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=48;
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(image,0,0,48,48);
    const pixels=context.getImageData(0,0,48,48).data;
    const ink=pixels.reduce((n,value,i)=>n+(i%4===3 && value>80?1:0),0);
    if(ink<60||ink>1800)errors.push(key+' coverage: '+ink);
  }
  return {count:art.names.length, errors};
}"""
CHECK_UI = r"""langCode => {
  setLang(langCode);
  if(typeof renderGuide==='function')renderGuide();
  const bad=[], pict=/[\p{Extended_Pictographic}\p{Regional_Indicator}\ufe0f]/u;
  const chrome=document.querySelectorAll('button,input[placeholder],#guideBody,#guideTitle,#nfMeta,.meta,.stamp');
  for(const el of chrome) {
    if(el.closest('.fns-note-preview,.daily-week-day,.note .editor,#nfEditor'))continue;
    const text=[el.textContent,el.title,el.placeholder,el.getAttribute('aria-label')].join(' ');
    if(pict.test(text)||text.includes('[['))bad.push([el.id||el.className,text.slice(0,120)]);
    if(el.matches('#nfTools .nfb')&&(!el.dataset.fnsIcon||!el.title||el.title!==el.getAttribute('aria-label')))
      bad.push(['missing editor label',el.outerHTML.slice(0,90)]);
    if(el.matches('button[data-fns-icon]')&&
       !(el.textContent.trim()||el.title||el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')))
      bad.push(['unnamed button',el.outerHTML.slice(0,90)]);
  }
  return {bad, tools:document.querySelectorAll('#nfTools .nfb[data-fns-icon]').length};
}"""

def run(browser, mobile):
    html=(ROOT/'assets/index.html').read_bytes()
    context=browser.new_context(viewport={'width':393 if mobile else 1280,'height':820},
                                is_mobile=mobile,has_touch=mobile)
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    def route(handler):
        if handler.request.url==URL:
            handler.fulfill(status=200,content_type='text/html; charset=utf-8',body=html)
        else:
            errors.append('Unexpected network request: '+handler.request.url)
            handler.abort()
    page.route('**/*',route)
    page.add_init_script('('+BRIDGE+')('+json.dumps(mobile)+')')
    page.goto(URL)
    page.wait_for_function('()=>started && !document.body.inert',timeout=5500)
    art=page.evaluate(CHECK_ICONS)
    assert art['count']>=70 and not art['errors'],art
    page.evaluate("document.getElementById('newBoard').click()")
    page.wait_for_function('()=>state.id && !transitioning',timeout=4000)
    page.evaluate("document.getElementById('add').click()")
    page.wait_for_function('()=>!!focusNote',timeout=4000)
    page.locator('#nfEditor').fill(PAYLOAD)
    for lang in LANGS:
        result=page.evaluate(CHECK_UI,lang)
        assert not result['bad'] and result['tools']==(22 if mobile else 23),(lang,result)
    page.evaluate('closeNoteFocus(true)')
    page.wait_for_function('()=>revision===persisted && !!window.saved',timeout=4500)
    saved=page.evaluate('window.saved.boards[0].notes[0]')
    assert saved['text']==PAYLOAD and PAYLOAD in saved['html'],saved
    assert 'data-fns-icon' not in saved['html'] and 'image/svg' not in saved['html']
    assert not errors,errors
    print('PASS', 'Android' if mobile else 'desktop', art['count'],'SVGs decoded,',
          result['tools'],'labelled editor tools, 8 languages, emoji and literal markers preserved')
    context.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu'])
        for mobile in (False,True):
            run(browser,mobile)
        browser.close()
