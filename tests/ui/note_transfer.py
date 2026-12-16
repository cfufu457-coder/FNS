"""One note transfer, offline Chromium with optional actual Rust storage."""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright
from cross_device import Device, open_device
from smoke import APP, route_offline
from card_color import PROFILE, board, connect, stored

ROOT=Path(__file__).resolve().parents[2]
NOTE={
  'app':'FNS','format':'fns-note','version':1,
  'note': {'id':'one','x':8000,'y':8000,'w':270,'html':'<b>Переносимая заметка</b> ✎','text':'ignored',
           'flag':'#f59e0b','bg':'#8e55aa','tpl':'paper','paperLines':False,
           'marks':[{'id':'m1','fx':.2,'fy':.4,'c':'#f59e0b'},{'id':'m2','fx':.4,'fy':.6,'c':'#123456'}],
           'markLinks':[['m1','m2']], 'imgs':[]}
}
EXPLICIT='«Первая строка»\n<img src="https://must-not-fetch.invalid/media">\n# Не разметка'
LIMIT=1024*1024


def pick(p,name,data,change_board=None,mobile=False):
    if mobile:
        p.locator('#navToggle').tap()
    button=p.locator('#fnsNoteTransferImport')
    with p.expect_file_chooser() as picker:
        (button.tap if mobile else button.click)()
    if change_board:
        board(p,change_board)
    picker.value.set_files({'name':name,'mimeType':'application/octet-stream','buffer':data})


def imported(p,n,id='a'):
    p.wait_for_function('([id,n])=>db.boards.find(b=>b.id===id).notes.length===n',arg=[id,n])
    stored(p)
    return p.evaluate('id=>db.boards.find(b=>b.id===id).notes.at(-1)',id)


def test_web(browser,html,rich):
    ctx,p,errs=connect(browser,html)
    network=[]
    p.on('request',lambda r:network.append(r.url))
    try:
        # Without an open board no import destination exists.
        expect(p.locator('#fnsNoteTransferImport')).to_be_hidden()
        board(p)
        pick(p,'заметка.txt',EXPLICIT.encode('utf-16'))
        first=imported(p,3)
        assert first['text']==EXPLICIT
        assert '&lt;img src=' in first['html'] and '<img ' not in first['html']
        p.locator('.note[data-id="'+first['id']+'"] .editor').click()
        expect(p.locator('#nfEditor')).to_contain_text('must-not-fetch.invalid')
        expect(p.locator('#nfEditor img')).to_have_count(0)
        with p.expect_download() as downloaded:
            p.locator('#fnsNoteTransferExport').click()
        name=downloaded.value.suggested_filename
        assert name.endswith('.fns-note.json')
        result=json.loads(downloaded.value.path().read_bytes())
        assert result['format']=='fns-note' and result['note']['text']==EXPLICIT
        p.locator('#nfBack').click()
        raw=copy.deepcopy(NOTE)
        if rich:
            raw['note'].update(cardColor='#24AACC',editorMode='presentation',
                               exportFormat='pptx',slides=[{'title':'Слайд','body':'Открывается после импорта'}])
        # Snapshot A before the dialog; its late result still writes to A,
        # not to B and not to a newly created board.
        pick(p,'move.fns-note.json',json.dumps(raw).encode(),change_board='b')
        last=imported(p,4)
        assert len(p.evaluate('db.boards'))==2 and p.evaluate('state.id')=='b'
        assert p.evaluate('state.notes.length')==0
        assert len({n['id'] for n in p.evaluate("db.boards[0].notes")})==4
        assert last['id']!='one' and last['text']=='Переносимая заметка ✎'
        keys=[m['id'] for m in last['marks']]
        assert set(keys).isdisjoint({'m1','m2'})
        assert last['markLinks']==[keys]
        if rich:
            assert last['cardColor']=='#24aacc'
            assert last['editorMode']=='presentation' and last['slides']==raw['note']['slides']
        pick(p,'опись.md',b'# Literal title\n**literal markdown**')
        md=imported(p,1,'b')
        assert md['text']=='# Literal title\n**literal markdown**'
        assert '<strong>' not in md['html']
        for name,data in [('report.docx',b'PK untrusted'),('too-long.txt',b'x'*(LIMIT+1)),
          ('broken.txt',b'bad\xff'),('future.fns-note.json',json.dumps(dict(NOTE,version=2)).encode()),
          ('not-a-note.fns-note.json',json.dumps(dict(NOTE,format='fns-workspace')).encode())]:
            pick(p,name,data)
            expect(p.locator('#fnsNoteTransferStatus')).to_contain_text('Нужен файл')
            assert p.evaluate('state.notes.length')==1
        p.reload();p.wait_for_function('() => started')
        board(p,'a')
        assert p.evaluate('state.notes.at(-1).id')==last['id']
        assert p.evaluate('state.links')==[['one','two']]
        assert all(url==APP for url in network),network
        assert not errs,errs
    finally:
        ctx.close()
    print('PASS: standalone note export/reimport; literal UTF16/Markdown; safe IDs/pins; frozen destination, malformed/oversize safe, no URL or new board')


def test_phone(browser,html):
    ctx,p,errs=connect(browser,html,True)
    try:
        board(p)
        pick(p,'mobile.txt',b'Note imported from the phone board',mobile=True)
        assert imported(p,3)['text']=='Note imported from the phone board'
        assert len(p.evaluate('db.boards'))==2
        assert not errs,errs
    finally:
        ctx.close()
    print('PASS: Android-layout board-menu note import into current board')


def test_native(browser,html,exe,rich):
    with tempfile.TemporaryDirectory(prefix='fns-note-only-rust-') as src, tempfile.TemporaryDirectory(prefix='fns-note-only-restore-') as dst:
        source=Device(exe,src,'windows');target=Device(exe,dst,'windows')
        try:
            source.seed(PROFILE);target.seed(PROFILE)
            p,e1=open_device(browser,html,source);q,e2=open_device(browser,html,target)
            board(p);board(q,'b')
            raw=copy.deepcopy(NOTE)
            if rich:
                raw['note'].update(cardColor='#24AACC',editorMode='presentation',slides=[{'title':'Слайд','body':'Улика'}])
            pick(p,'note.fns-note.json',json.dumps(raw).encode())
            n=imported(p,3)
            p.locator('.note[data-id="'+n['id']+'"] .editor').click()
            p.locator('#fnsNoteTransferExport').click()
            path=source.root/'export.fns-note.json'
            p.wait_for_function('!document.querySelector("#fnsNoteTransferExport").disabled')
            assert path.is_file()
            backup=json.loads(path.read_bytes())
            assert backup['format']=='fns-note' and 'boards' not in backup and 'settings' not in backup
            if rich:
                assert backup['note']['cardColor']=='#24aacc' and backup['note']['slides']==raw['note']['slides']
            prior=target.snapshot()
            pick(q,'note.fns-note.json',path.read_bytes())
            applied=imported(q,1,'b')
            assert applied['id']!=n['id'] and applied['text']==n['text'] and applied['markLinks']
            after=target.snapshot()
            assert len(after['boards'])==len(prior['boards'])==2
            assert after['boardLinks']==prior['boardLinks']
            assert after['boards'][1]['notes'][0]['id']==applied['id']
            if rich: assert after['boards'][1]['notes'][0]['cardColor']=='#24aacc'
            invalid=dict(backup,version=99)
            reply=target.send(json.dumps(dict(id=928861,cmd='export',data={'name':'Bad','content':invalid})))
            assert reply[1] is False and target.snapshot()==after
            primary=target.root/'workspace.json'
            original=primary.read_bytes()
            foreign=copy.deepcopy(after);foreign['boards'][0]['name']='Changed externally'
            foreign_bytes=json.dumps(foreign).encode();primary.write_bytes(foreign_bytes)
            pick(q,'retry.txt',b'Retry without duplicates')
            expect(q.locator('#storageIssue')).to_contain_text('Файл изменился')
            assert q.evaluate("state.notes.length")==2
            pending=q.evaluate("state.notes.at(-1).id")
            assert primary.read_bytes()==foreign_bytes
            primary.write_bytes(original)
            q.locator('#fnsNoteTransferImport').click()
            stored(q)
            assert target.snapshot()['boards'][1]['notes'][-1]['id']==pending
            assert len(target.snapshot()['boards'][1]['notes'])==2
            assert not e1 and not e2,(e1,e2)
            p.context.close();q.context.close()
        finally:
            source.close();target.close()
    print('PASS: real Rust native single-note export + validated import + disk; unsupported envelope rejected unchanged, conflict retry preserves note identity exactly once')


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--ipc',type=Path);args.add_argument('--rich',action='store_true')
    a=args.parse_args()
    html=(ROOT/'assets/index.html').read_text('utf-8')
    print('renderer SHA256:',hashlib.sha256(html.encode()).hexdigest())
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM'))
        try:
            test_web(browser,html,a.rich)
            test_phone(browser,html)
            if a.ipc:test_native(browser,html,a.ipc,a.rich)
        finally:
            browser.close()
