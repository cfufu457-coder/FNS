"""Offline Playwright tests for per-device assistant personalization."""
from pathlib import Path
import base64, json, os, sys
from playwright.sync_api import sync_playwright

url='https://localhost/index.html'
html=Path(sys.argv[1]).read_text() if len(sys.argv)>1 else Path('assets/index.html').read_text()
pixel=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')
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
        assert 'Создатель FNS' in page.locator('#fnsAssistantCredit').text_content()
        assert not page.locator('#fnsAbout').evaluate('(e)=>e.open')
        assert page.locator('#fnsAssistantEditor #fnsAssistantCredit').count()==0
        assert page.locator('#fnsAssistantCredit a').get_attribute('href')=='https://www.twitch.tv/cfufix_ktf'
        page.locator('#fnsAssistantName').fill('Лисёнок')
        for field in ('#fnsAssistantIdle','#fnsAssistantExit'):
            page.locator(field).set_input_files({'name':'test.png','mimeType':'image/png','buffer':pixel})
            page.wait_for_function("(id)=>!!document.querySelector(id).closest('section').querySelector('.fns-ap-preview img')",arg=field)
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
print('PASS: custom greeting/departure graphics, editable name and local-only persistence; attribution and Android Back')
