"""Offline note drawing: real PointerEvents, keyboard, PNG and local save."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright,expect
from studio import mount,take

HOME=Path(__file__).resolve().parents[2]
ART=Path(os.environ['FNS_DRAW_SHOTS']) if os.environ.get('FNS_DRAW_SHOTS') else None

def opened(browser,html,host,dims):
    p,err,blocked=mount(browser,dims,host,html)
    p.evaluate("""() => {
      enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true);
      nfEditor.innerHTML='<p>до после</p>';
      const text=nfEditor.firstChild.firstChild;
      nfEditor.focus();
      const r=document.createRange();r.setStart(text,3);r.collapse(true);
      const s=getSelection();s.removeAllRanges();s.addRange(r);
    }""")
    assert p.evaluate('fnsNoteDraw.open()')
    expect(p.locator('#fnsNoteDrawDialog')).to_be_visible()
    return p,err,blocked

def relative(page,x,y):
    r=page.locator('#fnsNoteDrawCanvas').bounding_box()
    return (r['x']+x*r['width']/640,r['y']+y*r['height']/400)

def alpha(page,x,y):
    return page.locator('#fnsNoteDrawCanvas').evaluate("(c,[x,y])=>c.getContext('2d').getImageData(x,y,1,1).data[3]",[x,y])

def pointer(page,points):
    page.mouse.move(*relative(page,*points[0]))
    page.mouse.down()
    for pos in points[1:]:page.mouse.move(*relative(page,*pos),steps=6)
    page.mouse.up()

def decoded(page,index):
    return page.locator('#nfEditor figure img').nth(index).evaluate("""async img=>{
      await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const x=c.getContext('2d');x.drawImage(img,0,0);return{
        mime:img.getAttribute('src').slice(0,22),len:img.getAttribute('src').length,
        size:[img.naturalWidth,img.naturalHeight],corner:[...x.getImageData(1,1,1,1).data],
        center:[...x.getImageData(200,100,1,1).data]
      }
    }""")

def run_windows(browser,html):
    p,err,blocked=opened(browser,html,'windows',(1366,820))
    l=p.locator
    try:
        canvas=l('#fnsNoteDrawCanvas')
        assert canvas.evaluate('e=>[e.width,e.height]')==[640,400]
        expect(l('#fnsNoteDrawInsert')).to_be_disabled()
        l('#fnsNoteDrawColor').fill('#1a8bcd')
        pointer(p,[(50,100),(330,100),(450,180)])
        assert alpha(p,200,100)==255
        l('#fnsNoteDrawErase').click()
        pointer(p,[(185,100),(215,100)])
        assert alpha(p,200,100)==0
        l('#fnsNoteDrawUndo').click()
        assert alpha(p,200,100)==255
        l('#fnsNoteDrawPen').click()
        canvas.press('Space');canvas.press('Shift+ArrowUp');canvas.press('Shift+ArrowRight');canvas.press('Space')
        assert alpha(p,320,194)>0
        canvas.press('Control+z')
        assert alpha(p,320,194)==0 and alpha(p,200,100)==255
        pointer(p,[(60,220),(100,220),(135,260),(185,238),(245,299),(285,270),(315,306),(380,280),(480,299)])
        take(p,ART,'FNS-note-draw-desktop')
        l('#fnsNoteDrawInsert').click()
        expect(l('#fnsNoteDrawDialog')).to_be_hidden()
        expect(l('#nfEditor figure img')).to_have_count(1)
        out=decoded(p,0)
        assert out['mime']=='data:image/png;base64,' and out['size']==[640,400] and out['len']<1024*1024,out
        assert out['corner']==[0,0,0,0] and out['center']==[26,139,205,255],out
        html_note=p.evaluate('nfEditor.innerHTML')
        assert html_note.index('до')<html_note.index('<figure')<html_note.index('после'),html_note
        p.evaluate('flushDb()')
        assert p.evaluate("state.notes[0].html.includes('data:image/png;base64,')")
        assert p.evaluate("focusNote.editorMode='presentation';!window.fnsNoteDraw.open()")
        p.evaluate('delete focusNote.editorMode')
        assert p.evaluate('window.fnsNoteDraw.open()')
        canvas.press('Space');canvas.press('ArrowDown');canvas.press('Escape')
        expect(l('#fnsNoteDrawDialog')).to_be_visible()
        expect(l('#fnsNoteDrawInsert')).to_be_disabled()
        canvas.press('Escape')
        expect(l('#fnsNoteDrawDialog')).to_be_hidden()
        expect(l('#noteFocus')).to_be_visible()
        p.wait_for_function("() => persisted>=revision && !savePending")
        assert p.evaluate("qaWorkspace.boards[0].notes[0].html.includes('data:image/png;base64,')")
        assert not err and not blocked,(err,blocked)
        print('PASS desktop real pointer, erase+undo, keyboard stroke+undo, PNG alpha, cursor preservation, note save, nested Escape, deny slides',flush=True)
    finally:p.context.close()

def run_touch(browser,html):
    p,err,blocked=opened(browser,html,'android',(320,570))
    l=p.locator
    try:
        box=l('#fnsNoteDrawDialog').bounding_box()
        assert box['x']>=9 and box['x']+box['width']<=311 and box['y']+box['height']<=560,box
        assert l('#fnsNoteDrawDialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        stage=l('#fnsNoteDrawCanvas')
        assert stage.evaluate('n=>getComputedStyle(n).touchAction')=='none'
        cd=p.context.new_cdp_session(p)
        x,y=relative(p,50,100);to_x,to_y=relative(p,350,100)
        cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
        cd.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':to_x,'y':to_y}]})
        cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        assert alpha(p,200,100)>0
        l('#fnsNoteDrawWhite').check()
        take(p,ART,'FNS-note-draw-android')
        l('#fnsNoteDrawInsert').tap()
        expect(l('#nfEditor figure img')).to_have_count(1)
        out=decoded(p,0)
        assert out['mime']=='data:image/png;base64,' and out['corner']==[255,255,255,255] and out['center'][3]==255,out
        assert p.evaluate('fnsNoteDraw.open()')
        assert p.evaluate('window.__fnsBackNative()')
        expect(l('#fnsNoteDrawDialog')).to_be_hidden()
        expect(l('#noteFocus')).to_be_visible()
        assert not err and not blocked,(err,blocked)
        print('PASS Android touch draw, viewport and targets, white backing, native Back only closes drawing',flush=True)
    finally:p.context.close()

def run_small(browser,html):
    p,err,blocked=opened(browser,html,'windows',(561,360))
    l=p.locator
    try:
        d=l('#fnsNoteDrawDialog')
        r=d.bounding_box()
        assert r['x']>=9 and r['y']>=9 and r['x']+r['width']<=552 and r['y']+r['height']<=351,r
        assert d.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        # Modal controls remain focusable and scroll into view if needed.
        for i in range(15):pointer(p,[(50+i*15,60),(50+i*15,70)])
        for i in range(12):l('#fnsNoteDrawUndo').click()
        expect(l('#fnsNoteDrawUndo')).to_be_disabled()
        assert alpha(p,50,60)>0 and alpha(p,260,60)==0
        l('#fnsNoteDrawClear').click()
        expect(l('#fnsNoteDrawInsert')).to_be_disabled()
        l('#fnsNoteDrawUndo').click()
        expect(l('#fnsNoteDrawInsert')).to_be_enabled()
        assert not err and not blocked,(err,blocked)
        print('PASS 561×360 bounds, 12-step undo cap, clear is undoable, no network',flush=True)
    finally:p.context.close()

if __name__=='__main__':
    text=(HOME/'assets/index.html').read_text('utf-8')
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or '/tmp/chromium',args=['--disable-gpu']) as browser:
            run_windows(browser,text);run_touch(browser,text);run_small(browser,text)
