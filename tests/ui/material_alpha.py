"""Offline pixel-level material regression for the bundled FNS renderer.

Chromium paints the exact CSS. Windows/Linux compositor replies are fixtures;
this test does not launch a native FNS window. CHROMIUM may set the binary.
"""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
from PIL import Image
from playwright.sync_api import expect, sync_playwright

HOME = 'https://localhost/index.html'
ENDPOINT = r'''
((kind, portable) => {
  const seed={boards:[{id:'one',name:'Материалы',notes:[{id:'n1',text:'План',html:'План',x:7900,y:7900}],links:[],x:80,y:60}],boardLinks:[],
    settings:{lang:'ru',transition:false,askTrain:false,cutsceneOn:false,cfufixEnabled:false,glassTheme:true,appOpacity:18,bgOpacity:0}};
  if(portable)seed.settings.windowMaterial='frosted';
  window.qaBrowser=false;window.qaSeen=[];window.qaGlass=false;
  window.qaCloseBrowser=()=>{qaBrowser=false;__fnsEvent('glassChanged');};
  const transport={postMessage(raw){
    const packet=JSON.parse(raw),{id,cmd,data}=packet;qaSeen.push(packet);
    let response=null;
    if(cmd==='load')response=seed;
    else if(cmd==='save')seed.settings=data.settings;
    else if(cmd==='openBrowser'&&kind==='windows'){
      qaBrowser=true;
      if(qaGlass){qaGlass=false;queueMicrotask(()=>__fnsEvent('glassChanged'));}
    }else if(cmd==='glass'){
      qaGlass=!qaBrowser&&data.enabled;
      response={supported:!qaBrowser,enabled:qaGlass,blur:false};
    }
    queueMicrotask(()=>__fnsReply(id,true,response));
  }};
  if(kind==='windows')(window.chrome||={}).webview=transport;
  else window.webkit={messageHandlers:{fns:transport}};
})(PLATFORM, PORTABLE);
'''


def open_page(browser, html, kind, portable=False):
    page = browser.new_page(viewport={'width':1060,'height':685}, reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors, unexpected = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def route(request):
        if request.request.url == HOME:
            request.fulfill(body=html, content_type='text/html;charset=utf-8')
        else:
            unexpected.append(request.request.url)
            request.abort()
    page.route('**/*', route)
    page.add_init_script(ENDPOINT.replace('PLATFORM',json.dumps(kind)).replace('PORTABLE',json.dumps(portable)))
    page.goto(HOME)
    return page, errors, unexpected


def alpha_image(page):
    image = page.screenshot(omit_background=True, animations='disabled')
    return Image.open(BytesIO(image)).convert('RGBA').getchannel('A')


def opaque(page):
    assert alpha_image(page).getextrema() == (255,255)


def local_only(page):
    expect(page.locator('html')).to_have_attribute('data-fns-window','local')
    assert not page.evaluate("qaSeen.some(p=>p.cmd==='glass')")
    assert not page.locator('html').evaluate("n=>n.hasAttribute('data-fns-native-transparent')")
    opaque(page)


def exercise(browser, html, kind):
    page, errors, unexpected = open_page(browser,html,kind)
    root, material = page.locator('html'), page.locator('#fnsWindowMaterial')
    try:
        local_only(page)
        page.evaluate("fnsNavigator.open('settings')")
        expect(page.locator('#fnsMaterialLabel')).to_have_text('Материал интерфейса')
        assert material.locator('option').all_text_contents() == ['Обычный','Матовое стекло']
        page.evaluate("setLang('en')")
        expect(page.locator('#fnsMaterialLabel')).to_have_text('Interface material')
        assert material.locator('option').all_text_contents() == ['Solid','Frosted glass']
        material.select_option('solid')
        assert not page.evaluate("qaSeen.some(p=>p.cmd==='glass')")
        opaque(page)
        material.select_option('frosted')
        expect(root).to_have_attribute('data-fns-window','desktop')
        assert page.evaluate('db.settings.windowMaterialBackdrop')
        assert 'windowMaterialBackdrop' not in page.evaluate('portableSettings(db.settings)')
        page.evaluate("fnsNavigator.open('boards')")
        alpha = alpha_image(page)
        low, high = alpha.getextrema()
        assert 0 < low < 255 == high, (kind, low, high)
        card = page.locator('.bcard').first
        label = card.locator('h3')
        expect(label).to_have_css('opacity','1')
        expect(card).to_have_css('opacity','1')
        bounds = card.bounding_box()
        assert bounds
        center = (round(bounds['x']+bounds['width']/2), round(bounds['y']+bounds['height']/2))
        card_alpha = alpha.getpixel(center)
        # A dense tint is intentional; the card's foreground and note paper
        # remain opaque. Test the effective backing, not an exact CSS color.
        assert card_alpha >= 250, (center,card_alpha,card.evaluate('e=>getComputedStyle(e).background'))
        page.evaluate('enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true)')
        paper, editor = page.locator('#nfPaper'), page.locator('#nfEditor')
        expect(editor).to_have_css('opacity','1')
        expect(paper).to_be_visible()
        paper_box = paper.bounding_box()
        assert paper_box
        paper_center = (round(paper_box['x']+paper_box['width']/2),round(paper_box['y']+100))
        assert alpha_image(page).getpixel(paper_center) == 255, paper_center
        page.evaluate("fnsNavigator.open('boards')")
        if kind == 'windows':
            page.evaluate('fnsWin.openBrowser()')
            expect(root).to_have_attribute('data-fns-window','local')
            assert page.evaluate("Object.keys(qaSeen.find(p=>p.cmd==='openBrowser')).sort().join(',')==='cmd,id'")
            opaque(page)
            page.evaluate('qaCloseBrowser()')
            expect(root).to_have_attribute('data-fns-window','desktop')
            assert alpha_image(page).getextrema()[0] < 255
        cdp = page.context.new_cdp_session(page)
        cdp.send('Emulation.setEmulatedMedia',{'features':[{'name':'prefers-reduced-transparency','value':'reduce'}]})
        assert page.evaluate("matchMedia('(prefers-reduced-transparency: reduce)').matches")
        expect(root).to_have_attribute('data-fns-flat','')
        assert page.evaluate("!qaGlass && !document.documentElement.hasAttribute('data-fns-native-transparent')")
        opaque(page)
        page.evaluate("__fnsEvent('blur')")
        assert 'win-inactive' not in page.locator('body').get_attribute('class')
        assert page.evaluate("qaSeen.filter(q=>q.cmd==='opacity').every(q=>q.data===1)")
        cdp.send('Emulation.setEmulatedMedia',{'features':[{'name':'prefers-reduced-transparency','value':'no-preference'}]})
        expect(root).to_have_attribute('data-fns-window','desktop')
        assert not errors and not unexpected, (errors,unexpected)
    finally:
        page.context.close()
    restored, errors, unexpected = open_page(browser,html,kind,portable=True)
    try:
        local_only(restored)
        assert not errors and not unexpected, (errors,unexpected)
    finally:
        restored.context.close()
    print(f'PASS {kind} native alpha {low}…{high}, card {card_alpha}, opaque paper, fallback, reduced transparency and portable restore')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--html', type=Path, default=Path(__file__).resolve().parents[2]/'assets/index.html')
    html = cli.parse_args().html.read_bytes()
    print('renderer SHA256:',sha256(html).hexdigest())
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM'))
        try:
            for kind in ('windows','linux'):
                exercise(browser,html,kind)
        finally:
            browser.close()
