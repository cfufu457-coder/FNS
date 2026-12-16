"""Direct raster transfer into FNS with disposable real Rust/IndexedDB workspaces.

CHROMIUM=/tmp/chromium python3 tests/ui/photo_destination.py --ipc target/debug/examples/ipc_smoke
Windows sends a synthetic native JPEG; the Rust save/export path is real.
No external site, OS Windows clipboard, or user profile is used.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright
from cross_device import Device, open_device
from smoke import APP, PIXEL, route_offline

ROOT = Path(__file__).resolve().parents[2]
PROFILE = {
    'boards': [
        {'id':'a','name':'Альфа','notes':[{'id':'n1','x':7940,'y':7920,'text':'До фото','html':'До фото','w':240}],'links':[]},
        {'id':'b','name':'Бета','notes':[],'links':[]},
    ],
    'boardLinks': [['a','b']],
    'settings': {'lang':'ru','transition':False,'cfufixEnabled':False,'cutsceneOn':False},
}
BASE64 = base64.b64encode(PIXEL).decode()


def goto_board(page, id):
    if page.evaluate('!!focusNote'):
        page.locator('#nfBack').click()
    if page.evaluate("hub.style.display==='none'"):
        page.locator('#home').click()
    page.locator(f'.bcard[data-id="{id}"] .bopen').click()
    page.wait_for_function('id => state.id === id', arg=id)


def saved(page):
    page.wait_for_function('() => persisted === revision && !savePending && !pendingJobs.size')


def images(page, board):
    return page.evaluate("""id => db.boards.find(b=>b.id===id).notes
        .map(n=>[n.id,[...n.html.matchAll(/<img src="([^"]+)"/g)].map(m=>m[1])])""", board)


def send_data(page, dest, kind, mime='image/png'):
    page.evaluate("""({dest,kind,data,mime}) => {
      const dt=new DataTransfer();
      if(kind==='photo'||kind==='unknown'||kind==='invalid'){
        const bytes=kind==='invalid'?'AAAA':data;
        dt.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'local-fixture',{type:mime}));
      }
      dt.setData('text/uri-list','https://source-removed.invalid/image.jpg');
      dt.setData('text/html','<img src="https://source-removed.invalid/image.jpg">');
      const el=document.querySelector(dest);
      if(kind==='photo')el.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true,clientX:560,clientY:450}));
      else el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
    }""", {'dest':dest,'kind':kind,'data':BASE64 if kind!='invalid' else 'AAAA','mime':mime})


def browser_check(browser, html):
    ctx = browser.new_context(accept_downloads=True, permissions=['clipboard-read','clipboard-write'])
    ctx.route('**/*', lambda r: route_offline(r, html, None))
    requests, errors = [], []
    page = ctx.new_page()
    page.on('request', lambda r: requests.append(r.url))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('localStorage.setItem("detectiveBoardsV2",JSON.stringify(' + json.dumps(PROFILE) + '))')
    page.goto(APP); page.wait_for_function('() => started')
    assert page.locator('#fnsPasteBoardPhoto').count()==0
    # No selected board: do not create an inbox or pick a prior board.
    send_data(page, 'body', 'invalid')
    expect(page.locator('#fnsBoardPhotoStatus')).to_contain_text('Сначала открой')
    assert images(page,'b') == []
    goto_board(page, 'b')
    send_data(page, '#wrap', 'url')
    send_data(page, '#wrap', 'unknown', 'image/svg+xml')
    send_data(page, '#wrap', 'invalid')
    expect(page.locator('#fnsBoardPhotoStatus')).to_contain_text('Не удалось вставить')
    assert images(page,'b') == []

    # Chromium actually stores the raster through its clipboard API, and
    # actual Ctrl+V on the canvas is handled (a synthetic event is not used).
    page.mouse.click(630, 400)
    page.evaluate("""async b64=>{
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({'image/png':new Blob([bytes],{type:'image/png'})})]);
    }""", BASE64)
    page.keyboard.press('Control+v')
    expect(page.locator('#board .note .editor img')).to_have_count(1)
    saved(page)
    first, = images(page, 'b')
    assert len(first[1]) == 1 and first[1][0].startswith('data:image/jpeg;base64,')
    send_data(page, '#wrap', 'photo')
    expect(page.locator('#board .note .editor img')).to_have_count(2)
    saved(page)
    all_photos = images(page, 'b')
    with page.expect_download() as downloaded:
        page.evaluate('exportWorkspace()')
    out = json.loads(downloaded.value.path().read_bytes())
    assert out['boardLinks']==[['a','b']]
    assert all_photos[0][1][0] in out['boards'][1]['notes'][0]['html']
    assert all_photos[1][1][0] in out['boards'][1]['notes'][1]['html']
    assert 'source-removed.invalid' not in json.dumps(out)
    page.reload(); page.wait_for_function('() => started')
    goto_board(page, 'b')
    assert images(page,'b') == all_photos
    expect(page.locator('#board .note .editor img')).to_have_count(2)
    page.locator('.note .editor').first.click()
    expect(page.locator('#nfEditor img')).to_have_count(1)
    page.wait_for_function('() => document.querySelector("#nfEditor img")?.naturalWidth > 0')
    assert not errors, errors
    assert all(url==APP or url.startswith(('blob:','data:')) for url in requests),requests
    ctx.close()
    print('PASS: real Ctrl+V + raster File drop on board, reject URL/HTML/SVG/broken bytes, no gallery writes/no network, offline reload and backup retain photo')


def intercept_photo(page):
    page.evaluate("""() => {
      window.photos={read:0, fallback:0, waits:[], actualClipboard:navigator.clipboard};
      Object.defineProperty(navigator,'clipboard',{value:{read:async()=>{photos.fallback++;return [];}}});
      const c=document.createElement('canvas');c.width=64;c.height=48;
      const ctx=c.getContext('2d');ctx.fillStyle='#ff257a';ctx.fillRect(0,0,64,48);
      ctx.fillStyle='#0440b0';ctx.fillRect(8,8,24,24);
      photos.jpeg=c.toDataURL('image/jpeg');
      const post=window.qaCall;
      window.qaCall=raw=>{
        const call=JSON.parse(raw);
        if(call.cmd==='readBrowserPhoto'){
          photos.read++;
          return new Promise(resolve=>photos.waits.push(data=>resolve([call.id,true,data])));
        }
        return post(raw);
      };
      photos.respond=(uri)=>photos.waits.shift()(uri===undefined?photos.jpeg:uri);
    }""")


def native_check(browser, html, ipc):
    with tempfile.TemporaryDirectory(prefix='fns-photo-rust-') as tmp:
        host=Device(ipc,tmp,'windows')
        try:
            host.seed(PROFILE)
            page, errors=open_device(browser,html,host)
            assert not any(cmd=='readBrowserPhoto' for cmd, _ in host.events)
            page.context.grant_permissions(['clipboard-read','clipboard-write'])
            intercept_photo(page)
            goto_board(page,'a')
            page.locator('.note .editor').click()
            paste=page.get_by_role('button',name='Вставить фото',exact=True)
            paste.click(click_count=2)
            page.wait_for_function('() => photos.waits.length === 1')
            assert page.evaluate('photos.read') == 1
            goto_board(page,'b')
            page.evaluate('photos.respond()')
            saved(page)
            assert len(images(page,'a')[0][1])==1
            assert images(page,'b')==[]
            assert host.snapshot()['boards'][0]['notes'][0]['html'].startswith('До фото')

            # Programmatic clicks cannot read Windows clipboard. A real
            # keyboard paste may see HTML while the native clipboard also
            # advertises a raster; the native result is the only insert.
            board_paste=page.locator('#fnsPasteBoardPhoto')
            board_paste.evaluate('b => b.click()')
            assert page.evaluate('photos.read')==1
            page.mouse.click(630,400)
            page.evaluate("""() => photos.actualClipboard.write([new ClipboardItem({
                'text/html':new Blob(['<img src="https://source-removed.invalid/image.jpg">'],{type:'text/html'})
            })])""")
            page.keyboard.press('Control+v')
            page.wait_for_function('() => photos.waits.length === 1')
            page.evaluate('photos.respond(null)')
            expect(page.locator('#fnsBoardPhotoStatus')).to_contain_text('Фото должно быть в буфере обмена')
            assert page.evaluate('photos.fallback')==0
            assert images(page,'b')==[]

            # The same Ctrl+V in normal text fields pastes text instead.
            goto_board(page,'a')
            page.locator('.note .editor').click()
            page.evaluate("photos.actualClipboard.writeText(' текст с клавиатуры')")
            page.locator('#nfEditor').press('Control+End')
            page.keyboard.press('Control+v')
            expect(page.locator('#nfEditor')).to_contain_text('текст с клавиатуры')
            assert page.evaluate('photos.read')==2
            saved(page)
            goto_board(page,'b')
            saved(page)

            # Pose a newer outside version exclusively in this test directory.
            primary=host.root/'workspace.json'
            prior=primary.read_bytes()
            foreign=json.loads(prior)
            foreign['boards'][0]['name']='Другая запись'
            other=json.dumps(foreign,ensure_ascii=False).encode()
            primary.write_bytes(other)
            board_paste=page.locator('#fnsPasteBoardPhoto')
            board_paste.click()
            page.wait_for_function('() => photos.waits.length === 1')
            page.evaluate('photos.respond()')
            page.wait_for_function("""() => db.boards.find(b=>b.id==='b').notes
                .some(n=>(n.html||'').includes('data:image/jpeg;base64,'))""")
            expect(page.locator('#storageIssue')).to_contain_text('Файл изменился')
            first=images(page,'b')
            assert len(first)==1 and len(first[0][1])==1
            assert primary.read_bytes()==other
            # Repeated paste while failed means retrying that storage job, not
            # another clipboard read or another inserted card.
            board_paste.click()
            page.wait_for_function('() => !pendingJobs.size')
            assert page.evaluate('photos.read')==3
            assert images(page,'b')==first
            primary.write_bytes(prior)
            page.locator('#storageIssue button').click()
            saved(page)
            assert images(page,'b')==first
            assert first[0][1][0] in host.snapshot()['boards'][1]['notes'][0]['html']

            # Bad native data is not permission to read the global clipboard.
            board_paste.click()
            page.wait_for_function('() => photos.waits.length === 1')
            page.evaluate("photos.respond('data:image/jpeg;base64,bm90LWFuLWltYWdl')")
            expect(page.locator('#fnsBoardPhotoStatus')).to_contain_text('Не удалось вставить')
            assert page.evaluate('photos.fallback')==0 and images(page,'b')==first

            # Deleting the selected note while decoding must not redirect
            # to the current board or fabricate a new note.
            goto_board(page,'a')
            page.locator('.note .editor').click()
            paste.click()
            page.wait_for_function('() => photos.waits.length === 1')
            page.locator('#nfBack').click()
            remove=page.locator('.note .mins button').last
            remove.click();remove.click()
            goto_board(page,'b')
            page.evaluate('photos.respond()')
            expect(page.locator('#fnsBoardPhotoStatus')).to_contain_text('удалена')
            saved(page)
            assert images(page,'a')==[] and images(page,'b')==first

            # Close while Native copy is pending. The close handshake waits
            # for the registered photo operation through durable Rust save.
            board_paste.click()
            page.wait_for_function('() => photos.waits.length === 1')
            page.evaluate("window.__fnsEvent('close')")
            assert page.evaluate('closing && pendingJobs.size>0')
            assert ('close','close') not in host.events
            page.evaluate('photos.respond()')
            for _ in range(120):
                if ('close','close') in host.events: break
                page.wait_for_timeout(15)
            assert host.events[-1]==('close','close')
            assert [len(row[1]) for row in images(page,'b')]==[1,1]
            assert len(host.snapshot()['boards'][1]['notes'])==2
            assert not errors, errors
            page.context.close()
        finally:
            host.close()
    print('PASS: Windows photo transport into originally selected note, duplicate-click suppression, Rust conflict/retry, deleted target, invalid payload, pending photo through close')


if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--ipc',type=Path)
    opts=cli.parse_args()
    html=(ROOT/'assets/index.html').read_text('utf-8')
    print('renderer SHA256:',hashlib.sha256(html.encode()).hexdigest())
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM'))
        try:
            browser_check(browser,html)
            if opts.ipc:
                native_check(browser,html,opts.ipc)
        finally:
            browser.close()
