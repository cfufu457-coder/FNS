"""Public regression for the desktopSlim note port. Real browser input, mock binary
sender; tests/fls_note_contract.py separately exercises the real composed FLS host."""
import copy
import hashlib
import json
import os
from pathlib import Path
import sys
from playwright.sync_api import expect, sync_playwright
from fls_thumbnail_modal import ART, INIT, PORTS, SEED, APP

def verify(browser, html, platform):
    board_id='test'
    pixel=ART[0]
    asset='fls_'+hashlib.sha256(pixel).hexdigest()
    source=f'./note-images/{board_id}/{asset}'
    seed=copy.deepcopy(SEED)
    seed['boards'][0]['notes']=[dict(id='paper',x=8000,y=8000,w=220,html='<p>Текст останется</p>',text='Текст останется',imgs=[])]
    module=dict(id='draw',kind='fls_editor',pos={'x':7745,'y':8000},size={'x':560,'y':430},mode='Normal',version=1,state={'width':16,'height':16})
    seed['boards'][0]['modules']=[module]
    records,links=[module],[]
    save=[seed];calls=[];errors=[]
    def ipc(raw):
        msg=json.loads(raw);cmd=msg['cmd'];req=msg.get('data')
        calls.append((cmd,req))
        out=None
        if cmd=='load':out=save[0]
        if cmd=='save':save[0]=req
        if cmd=='canvas':
            op=req['op']
            if op=='link':
                links.append(dict(to=req['to'],**{'from':req['from']}))
            payload=[]
            if op=='command' and req.get('name')=='publish' and links:
                payload.append(dict(id='paper',kind='note-image',asset_id=asset,source=source))
            out=dict(boardId='test',modules=records,moduleLinks=links,assets={},assetIds=[],
                committed=op not in {'open','snapshot'},noteOutputs=payload,
                kinds=[dict(kind='fls_editor',title='FLS',trust='builtin_native',presentation='overlay')],
                views=[dict(id='draw',title='FLS',ports=PORTS,presentation='overlay',view=dict(component='fls_editor',props=module['state']))])
        if cmd=='getAutostart':out=dict(supported=False,enabled=False)
        return [msg['id'],True,out]
    context=browser.new_context(viewport={'width':1320,'height':850},service_workers='block');page=context.new_page()
    page.set_default_timeout(6000);page.expose_function('flsQA',ipc)
    script=INIT.replace("brush.textContent='Кисть';","brush.textContent='Передать PNG';brush.onclick=()=>host.command('publish',{});")
    page.add_init_script(script.replace('PLATFORM',json.dumps(platform)));page.on('pageerror',lambda e: errors.append(str(e)))
    def route(r):
        if r.request.url==APP:r.fulfill(content_type='text/html;charset=utf-8',body=html)
        elif r.request.url=='https://localhost/'+source[2:]:r.fulfill(content_type='image/png',body=pixel)
        else:r.abort()
    page.route('**/*',route);loc=page.locator
    try:
        page.goto(APP);loc('.bcard .bopen').click()
        # Align the mixed node/note pair so both can be clicked normally.
        page.evaluate('centerOn(7970,8100,.85)')
        note=loc('.note[data-id="paper"]');card=loc('[data-module-id="draw"]')
        card.locator('[data-port-key=image_out]').click()
        note.locator('.fns-board-preview-copy').click()
        expect(loc('.fns-canvas-links path')).to_have_count(1)
        card.locator('.fns-app-thumbnail').click()
        publish=loc('dialog').get_by_role('button',name='Передать PNG')
        publish.click()
        page.wait_for_function('()=>db.boards[0].notes[0].html.includes("./note-images/")')
        publish.click()
        loc('[data-app-dismiss]').click()
        thumb=note.locator('.fns-photo-thumbnail')
        expect(thumb).to_have_attribute('src',source);assert thumb.evaluate('async e=>{await e.decode();return e.naturalWidth===16}')
        note.locator('[data-fns-icon=book]').click()
        photo=loc('#nfEditor figure.doc-img img');expect(photo).to_have_count(1);expect(photo).to_have_attribute('src',source)
        expect(loc('#nfEditor')).to_contain_text('Текст останется')
        loc('#nfEditor').press('Control+End');page.keyboard.insert_text(' после рисунка')
        loc('#nfBack').click()
        page.wait_for_function('()=>persisted===revision&&!savePending')
        project=save[0]['boards'][0]['notes'][0]['html']
        assert project.count(source)==1 and 'после рисунка' in project and 'base64' not in project,project
        assert not errors,errors
    finally:
        context.close()

if __name__=='__main__':
    data=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/'assets/index.html').read_text('utf-8')
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM')) as browser:
            for platform in ('windows','linux'):
                verify(browser,data,platform)
                print('PASS:',platform,'PNG port -> note click, publish, no duplicate, caption, saved reference')
