"""Card color proof on shipped renderer and a temporary Rust/browser profile.

CHROMIUM=/tmp/chromium python3 tests/ui/card_color.py [--ipc PATH] [--versioned]
"""
import argparse
import copy
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright
from cross_device import Device, open_device
from smoke import APP, route_offline

ROOT=Path(__file__).resolve().parents[2]
PROFILE={
    'boards': [
        {'id':'a','name':'Оформление','notes':[
            {'id':'one','x':7940,'y':7920,'text':'Карточка','html':'Карточка','w':260,
             'flag':'#f59e0b','bg':'#8e55aa','tpl':'paper','paperLines':False},
            {'id':'two','x':8325,'y':7920,'text':'Вторая карточка','html':'Вторая карточка','w':260,
             'flag':None,'bg':None},
        ],'links':[['one','two']]},
        {'id':'b','name':'Другая','notes':[],'links':[]},
    ],
    'boardLinks':[['a','b']],
    'settings':{'lang':'ru','transition':False,'cfufixEnabled':False,'cutsceneOn':False},
}


def stored(page):
    page.wait_for_function('() => persisted === revision && !savePending && !pendingJobs.size')
    assert not page.locator('#storageIssue').count()


def board(page,id='a'):
    if page.evaluate("!!focusNote"):page.locator('#nfBack').click()
    if page.evaluate("hub.style.display==='none'"):page.locator('#home').click()
    page.locator(f'.bcard[data-id="{id}"] .bopen').click()
    page.wait_for_function('id => state.id === id',arg=id)


def note(page,id='one'):
    return page.locator(f'.note[data-id="{id}"]')


def color_dialog(page,id='one',mobile=False):
    a=note(page,id)
    if mobile:
        a.locator('.phoneOptions').tap()
        page.locator('#phoneNoteSheet').get_by_role('button',name='Цвет карточки',exact=True).tap()
    else:
        a.hover()
        a.locator('.note-card-color').click()
    expect(page.locator('#fnsCardColorDialog')).to_be_visible()
    expect(page.locator('.card-color-chip')).to_have_count(24)
    return page.locator('#fnsCardColorDialog')


def custom(p,value,id='one',mobile=False):
    dlg=color_dialog(p,id,mobile)
    dlg.locator('#fnsCardColorHex').fill(value)
    dlg.locator('#fnsCardColorApply').click()
    expect(dlg).to_be_hidden()
    stored(p)


def user_note(p,id='one'):
    return p.evaluate('id => get(id)',id)


def flags(p):
    card=note(p)
    card.locator('.flag').click()
    card.locator('.flag-palette button').nth(3).click()
    stored(p)
    assert user_note(p)['flag']=='#f59e0b'
    card.locator('.flag').click(button='right')
    stored(p)
    assert user_note(p)['flag'] is None


def lifecycle(p):
    board(p)
    a=note(p)
    assert 'cardColor' not in user_note(p)
    assert 'linear-gradient' in a.evaluate('el => el.style.background')
    color_dialog(p).get_by_role('button',name='Цвет карточки #FFD466',exact=True).click()
    stored(p)
    expect(a).to_have_attribute('data-card-color','#ffd466')
    expect(a).to_have_css('background-color','rgb(255, 212, 102)')
    assert user_note(p)['flag']=='#f59e0b' and user_note(p)['tpl']=='paper'
    flags(p)
    expect(a).to_have_attribute('data-card-color','#ffd466')
    expect(a).to_have_css('background-color','rgb(255, 212, 102)')
    assert user_note(p)['bg']=='#8e55aa'
    dlg=color_dialog(p)
    dlg.locator('#fnsCardColorHex').fill('url(foo)')
    dlg.locator('#fnsCardColorApply').click()
    expect(dlg).to_be_visible()
    assert user_note(p)['cardColor']=='#ffd466'
    dlg.locator('#fnsCardColorHex').fill('#FFFFFF')
    p.keyboard.press('Escape')
    expect(dlg).to_be_hidden()
    assert user_note(p)['cardColor']=='#ffd466'
    custom(p,' 3ABAC3 ')
    expect(a).to_have_css('background-color','rgb(58, 186, 195)')
    expect(a.locator('.editor')).to_have_css('color','rgb(0, 0, 0)')
    p.reload();p.wait_for_function('() => started')
    board(p)
    assert user_note(p)['cardColor']=='#3abac3'
    custom(p,'#141019')
    expect(a.locator('.editor')).to_have_css('color','rgb(255, 255, 255)')
    a.locator('.editor').click()
    assert p.evaluate('focusNote.tpl')=='paper'
    expect(p.locator('#nfLinesChk')).not_to_be_checked()
    p.locator('#nfBack').click()
    color_dialog(p).locator('#fnsCardColorReset').click()
    stored(p)
    assert user_note(p)['cardColor'] is None and user_note(p)['bg']=='#8e55aa'
    assert a.get_attribute('data-card-color') is None
    assert a.evaluate('el=>el.style.background')==''
    # Setting an old-style marker on a default card must not recolor the card
    # either live or after reloading the saved profile.
    b=note(p,'two')
    b.locator('.flag').click()
    b.locator('.flag-palette button').nth(1).click()
    stored(p)
    assert user_note(p,'two')['flag']=='#ec4899'
    assert user_note(p,'two')['cardColor'] is None and user_note(p,'two')['bg'] is None
    custom(p,'#7565c8',id='two')
    p.reload();p.wait_for_function('() => started')
    board(p)
    assert user_note(p)['cardColor'] is None and user_note(p,'two')['cardColor']=='#7565c8'
    assert a.evaluate('el=>el.style.background')==''
    assert p.evaluate('state.links')==[['one','two']]
    # If a late operation manages to change the board via app navigation,
    # full modal editing is never silently redirected to the new board.
    color_dialog(p)
    p.evaluate("enterBoard(db.boards.find(b=>b.id==='b'))")
    p.locator('#fnsCardColorHex').fill('#fa8b51')
    p.locator('#fnsCardColorApply').click()
    expect(dlg).to_be_hidden()
    assert p.evaluate("db.boards[0].notes[0].cardColor===null&&db.boards[1].notes.length===0")


def connect(browser,html,android=False):
    ctx=browser.new_context(viewport={'width':390 if android else 1440,'height':873},
        is_mobile=android,has_touch=android,accept_downloads=True)
    ctx.route('**/*',lambda r:route_offline(r,html,None))
    p=ctx.new_page()
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    if android:
        p.add_init_script('''(() => {
          let saved = JSON.parse(localStorage.getItem('mock')) || DATA;
          window.__fnsAndroid = {postMessage(raw){
            const q=JSON.parse(raw);
            const value=q.cmd==='load'?saved:null;
            if(q.cmd==='save'){saved=q.data;localStorage.setItem('mock',JSON.stringify(q.data));}
            queueMicrotask(()=>window.__fnsReply(q.id,true,value));
          }};
        })();'''.replace('DATA',json.dumps(PROFILE)))
    else:
        ctx.add_init_script("(() => {if(!localStorage.getItem('detectiveBoardsV2'))localStorage.setItem('detectiveBoardsV2',JSON.stringify("+json.dumps(PROFILE)+"));})();")
    p.set_default_timeout(7000)
    p.goto(APP);p.wait_for_function('() => started')
    return ctx,p,errs


def web_test(browser,html,ver):
    c,p,errors=connect(browser,html)
    try:
        # Merely opening/closing the picker doesn't alter an old workspace.
        board(p)
        color_dialog(p).locator('#fnsCardColorCancel').click()
        assert 'cardColor' not in user_note(p)
        lifecycle(p)
        with p.expect_download() as downloaded:
            p.evaluate('exportWorkspace()')
        data=json.loads(downloaded.value.path().read_bytes())
        assert data['boards'][0]['notes'][0]['cardColor'] is None
        assert data['boards'][0]['notes'][1]['cardColor']=='#7565c8'
        if ver:
            assert data['version']==3 and data['format']=='fns-workspace'
            downgraded=dict(data,version=1)
            assert p.evaluate("v=>importBoards(new File([JSON.stringify(v)],'old.json')).then(()=>false,()=>true)",downgraded)
        assert not errors,errors
    finally:
        c.close()
    print('PASS: unchanged legacy color, desktop palette/custom hex/validation, no cross-board action, reset, ink, flag separation, reload and offline backup')


def phone_test(browser,html):
    c,p,errors=connect(browser,html,True)
    try:
        board(p)
        dlg=color_dialog(p,mobile=True)
        assert dlg.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
        dlg.locator('[data-hex="#adce62"]').tap()
        stored(p)
        assert user_note(p)['cardColor']=='#adce62'
        p.reload();p.wait_for_function('() => started')
        board(p)
        expect(note(p)).to_have_attribute('data-card-color','#adce62')
        assert user_note(p)['flag']=='#f59e0b'
        assert not errors,errors
    finally:
        c.close()
    print('PASS: Android-layout actions sheet, 390px dialog, color and untouched flag restored')


def native_test(browser,html,exe,ver):
    with tempfile.TemporaryDirectory(prefix='fns-card-persistence-') as src, tempfile.TemporaryDirectory(prefix='fns-card-import-') as dst:
        source=Device(exe,src,'windows')
        target=Device(exe,dst,'windows')
        try:
            source.seed(PROFILE)
            target.seed({'boards':[],'boardLinks':[],'settings':{'lang':'ru','transition':False}})
            p,e1=open_device(browser,html,source)
            lifecycle(p)
            p.evaluate('exportWorkspace()')
            file=source.root/'export.fns-backup.json'
            assert file.exists()
            full=json.loads(file.read_bytes())
            assert full['boards'][0]['notes'][1]['cardColor']=='#7565c8'
            if ver: assert full['version']==3
            p.evaluate("enterBoard(db.boards.find(b=>b.id==='a'))")
            p.evaluate('exportBoard()')
            single=source.root/'export.fns.json'
            assert single.exists()
            if ver:
                assert json.loads(single.read_bytes())['format']=='fns-board'
                assert json.loads(single.read_bytes())['version']==2
            assert not e1,e1
            q,e2=open_device(browser,html,target)
            for path in (single,file):
                # Full via app's validated import, adds independent copies.
                q.locator('#importFile').set_input_files(path)
                q.wait_for_function('() => !importingTransfer')
                stored(q)
            disk=target.snapshot()
            assert len(disk['boards'])==3
            pair=disk['boards'][0]['notes']
            assert [n['cardColor'] for n in pair]==[None,'#7565c8']
            bad=copy.deepcopy(disk);bad['boards'][0]['notes'][0]['cardColor']='red'
            reply=target.send(json.dumps(dict(id=980099,cmd='save',data=bad)))
            assert reply[1] is False and target.snapshot()==disk
            assert not e2,e2
            p.context.close();q.context.close()
        finally:
            source.close();target.close()
    print('PASS: real Rust disk, single-board and full backup color round-trip; native rejects non-hex without overwrite')


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--ipc',type=Path)
    args.add_argument('--versioned',action='store_true')
    a=args.parse_args()
    html=(ROOT/'assets/index.html').read_text('utf-8')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM'))
        try:
            web_test(browser,html,a.versioned)
            phone_test(browser,html)
            if a.ipc:native_test(browser,html,a.ipc,a.versioned)
        finally:
            browser.close()
