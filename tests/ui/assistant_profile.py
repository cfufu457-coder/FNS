"""Offline Playwright tests for per-device assistant personalization."""
from pathlib import Path
import json, os, struct, sys, zlib
from playwright.sync_api import sync_playwright

url='https://localhost/index.html'
html=Path(sys.argv[1]).read_text() if len(sys.argv)>1 else Path('assets/index.html').read_text()

def sprite_pixel(color):
    def chunk(key,payload):
        body=key+payload
        return struct.pack('>I',len(payload))+body+struct.pack('>I',zlib.crc32(body))
    line=bytes((0,0,0,0,0,*color))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',2,2,8,6,0,0,0))+
            chunk(b'IDAT',zlib.compress(line*2))+chunk(b'IEND',b''))

with sync_playwright() as pw:
    with pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
        page=browser.new_page(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True, accept_downloads=True)
        page.route('**/*',lambda route: route.fulfill(content_type='text/html',body=html) if route.request.url==url else route.abort())
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.goto(url)
        page.wait_for_function('()=>window.fnsAssistantProfile && started')
        page.locator('#langBtns [data-lang=ru]').click()
        page.evaluate("window.fnsAssistantProfile.open()")
        assert page.locator('#fnsAssistantEditor').is_visible()
        assert page.locator('#fnsCfufixSettings #fnsAssistantSettings').count()==1
        assert page.evaluate('() => [window.fnsAssistantProfile.get().idle, window.fnsAssistantProfile.get().exit]')==[None,None]
        examples=page.locator('#fnsAssistantEditor .fns-ap-example svg')
        assert examples.count()==2 and all(example.is_visible() for example in examples.all())
        assert examples.nth(0).inner_html()!=examples.nth(1).inner_html()
        assert not page.locator('.fns-ap-example [href], .fns-ap-example image, .fns-ap-example script').count()
        assert '8 МиБ' in page.locator('#fnsAssistantSpriteHint').text_content()
        assert 'PNG или WebP' in page.locator('#fnsAssistantSpriteHint').text_content()
        assert 'здоровается' in page.locator('#fnsAssistantSprite-idle').text_content()
        assert 'прощание' in page.locator('#fnsAssistantSprite-exit').text_content()
        page.set_viewport_size({'width':320,'height':650})
        assert page.locator('#fnsAssistantEditor').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
        assert page.locator('.fns-ap-card').evaluate_all('(cards)=>cards.every(e=>e.scrollWidth<=e.clientWidth+1)')
        page.set_viewport_size({'width':390,'height':844})
        page.evaluate("document.documentElement.lang='en'")
        page.wait_for_function("() => document.querySelector('#fnsAssistantSpriteHint').textContent.includes('8 MiB')")
        assert 'says hello' in page.locator('#fnsAssistantSprite-idle').text_content()
        assert 'waves goodbye' in page.locator('#fnsAssistantSprite-exit').text_content()
        page.evaluate("document.documentElement.lang='ru'")
        page.wait_for_function("() => document.querySelector('#fnsAssistantSpriteHint').textContent.includes('МиБ')")
        assert 'Создатель FNS' in page.locator('#fnsAssistantCredit').text_content()
        assert not page.locator('#fnsAbout').evaluate('(e)=>e.open')
        assert page.locator('#fnsAssistantEditor #fnsAssistantCredit').count()==0
        assert page.locator('#fnsAssistantCredit a').get_attribute('href')=='https://www.twitch.tv/cfufix_ktf'
        page.locator('#fnsAssistantName').fill('Лисёнок')
        for field,color in (('#fnsAssistantIdle',(80,200,140,255)),('#fnsAssistantExit',(200,140,80,255))):
            page.locator(field).set_input_files({'name':'test.png','mimeType':'image/png','buffer':sprite_pixel(color)})
            page.wait_for_function("(id)=>!!document.querySelector(id).closest('section').querySelector('.fns-ap-preview img')",arg=field)
        assert all(example.is_visible() for example in examples.all())
        assert page.locator('.fns-ap-visuals.has-upload').count()==2
        assert page.locator('.fns-ap-preview img').evaluate_all("""async images => {
            for (const img of images) {
                await img.decode();
                const canvas = document.createElement('canvas');
                canvas.width=img.naturalWidth; canvas.height=img.naturalHeight;
                const ctx=canvas.getContext('2d');
                ctx.drawImage(img,0,0);
                if (ctx.getImageData(0,0,1,1).data[3] !== 0 ||
                    ctx.getImageData(1,0,1,1).data[3] !== 255) return false;
            }
            return images.length===2 && images[0].src!==images[1].src;
        }""")
        page.locator('#fnsAssistantEditor button').get_by_text('Сохранить',exact=True).click()
        page.wait_for_function('()=>persisted===revision')
        page.reload()
        page.wait_for_function('()=>window.fnsAssistantProfile && started')
        v=page.evaluate('window.fnsAssistantProfile.get()')
        assert v['name']=='Лисёнок' and v['idle'].startswith('data:image/webp') and v['exit'].startswith('data:image/webp')
        assert page.evaluate("window.fnsAssistantProfile.safeImage('data:image/webp;base64,AAAAAAAAAAAAAAAA')") is None
        with page.expect_download() as h:
            page.evaluate("exportWorkspace()")
        backup=json.loads(h.value.path().read_bytes())
        assert 'assistantProfile' not in backup['settings'] and 'Лисёнок' not in json.dumps(backup,ensure_ascii=False)
        page.evaluate("window.fnsAssistantProfile.open()")
        assert page.evaluate("window.__fnsBackNative()") is True
        assert not page.locator('#fnsAssistantEditor').is_visible()
        assert not errors,errors
print('PASS: two built-in sprite examples, 320px layout, RU/EN copy, distinct transparent previews and local-only persistence; attribution and Android Back')
