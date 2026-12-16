"""Actual scratchpad selection gestures and raster integrity offline."""
from pathlib import Path
import os

from playwright.sync_api import sync_playwright, expect
from note_draw import opened, pointer, relative
from note_raster_tools import pixel


def ctl(p, suffix):
    return p.locator('#fnsNoteDraw'+suffix)


def png(p):
    return ctl(p,'Canvas').evaluate('c=>c.toDataURL()')


def painted(p,color,points):
    ctl(p,'Pen').click()
    ctl(p,'Color').fill(color)
    ctl(p,'Canvas').scroll_into_view_if_needed()
    pointer(p,points)


def draw(p,pts):
    ctl(p,'Canvas').scroll_into_view_if_needed()
    pointer(p,pts)


def run_windows(browser, html):
    p,err,blocked=opened(browser,html,'windows',(1280,800))
    try:
        # Two layers crossing the selection: only the active one moves.
        painted(p,'#21854f',[(75,130),(525,130)])
        ctl(p,'LayerBox').locator('summary').click()
        ctl(p,'LayerAdd').click()
        ctl(p,'LayerBox').locator('summary').click()
        painted(p,'#ee2233',[(95,130),(535,130)])
        before=png(p)
        ctl(p,'SelectionBox').locator('summary').click()
        expect(ctl(p,'SelectCopy')).to_be_disabled()
        ctl(p,'SelectRect').click()
        draw(p,[(145,100),(240,170)])
        expect(ctl(p,'SelectMove')).to_have_attribute('aria-pressed','true')
        expect(ctl(p,'SelectCopy')).to_be_enabled()
        d=p.locator('#fnsNoteDrawSelectionOverlay .fns-selection-outline').get_attribute('d')
        assert d and 'L' in d,d
        assert png(p)==before,'selection paint leaked into exported canvas'

        # A drag previews live and Escape reverts all pixels, including unrelated layers.
        ctl(p,'Canvas').scroll_into_view_if_needed()
        p.mouse.move(*relative(p,180,130));p.mouse.down()
        p.mouse.move(*relative(p,340,210),steps=6)
        p.wait_for_function("""() => document.querySelector('#fnsNoteDrawCanvas').getContext('2d').getImageData(340,210,1,1).data[3]===255""")
        assert pixel(p,180,130)==[33,133,79,255]
        p.keyboard.press('Escape');p.mouse.up()
        assert png(p)==before

        draw(p,[(180,130),(340,210)])
        moved=png(p)
        assert moved!=before
        assert pixel(p,180,130)==[33,133,79,255]
        assert pixel(p,340,210)==[238,34,51,255]
        assert pixel(p,350,130)==[238,34,51,255]
        ctl(p,'Undo').click()
        assert png(p)==before
        ctl(p,'Redo').click()
        assert png(p)==moved

        # No OS clipboard access: the internal buffer can be used via keyboard.
        canvas=ctl(p,'Canvas')
        canvas.press('Control+c')
        expect(ctl(p,'SelectPaste')).to_be_enabled()
        canvas.press('Delete')
        assert pixel(p,340,210)[3]==0
        canvas.press('Control+z')
        assert png(p)==moved
        canvas.press('Control+x')
        assert pixel(p,340,210)[3]==0
        canvas.press('Control+v')
        assert pixel(p,352,222)==[238,34,51,255]
        ctl(p,'Undo').click()
        assert pixel(p,352,222)[3]==0
        ctl(p,'Undo').click()
        assert png(p)==moved

        ctl(p,'SelectLasso').click()
        draw(p,[(90,102),(267,102),(90,259),(90,102)])
        assert png(p)==moved
        # The filter hook applies only to actual selected pixels, not bbox.
        assert p.evaluate("""() => fnsNoteDraw.editActive(img=>{
          for(let i=0;i<img.data.length;i+=4){
            if(img.data[i+3]){img.data[i]=17;img.data[i+1]=88;img.data[i+2]=233;}
          }
        })""")
        filtered=png(p)
        assert pixel(p,120,130)==[17,88,233,255]
        assert pixel(p,257,130)==[238,34,51,255], 'should not affect painted pixels outside the lasso but inside its bounds'
        assert pixel(p,510,130)==[238,34,51,255]
        assert pixel(p,215,130)==[33,133,79,255], 'should not affect lower layer'
        assert p.evaluate("!fnsNoteDraw.editActive(()=>({width:1,height:1,data:new Uint8ClampedArray(4)}))")
        assert p.evaluate("!fnsNoteDraw.editActive(()=>{throw Error('rejected')})")
        assert p.evaluate('!fnsNoteDraw.editActive(()=>false)')
        assert filtered==png(p)
        ctl(p,'Undo').click()
        assert png(p)==moved
        ctl(p,'Redo').click()
        assert png(p)==filtered

        ctl(p,'Insert').click()
        expect(ctl(p,'Dialog')).to_be_hidden()
        pic=p.locator('#nfEditor figure img')
        expect(pic).to_have_count(1)
        assert pic.get_attribute('src')==filtered
        # New scratchpad: internal clipboard does not escape to another drawing.
        assert p.evaluate("""() => {
          let count=0;
          document.addEventListener('fns-note-draw-open',()=>{
            if(document.querySelector('#fnsNoteDrawDialog[open] #fnsNoteDrawExtraTools'))count++;
          },{once:true});
          return fnsNoteDraw.open() && count===1;
        }""")
        ctl(p,'SelectionBox').locator('summary').click()
        expect(ctl(p,'SelectPaste')).to_be_disabled()
        assert not err and not blocked,(err,blocked)
        print('PASS Windows rectangle move and cancel, layer isolation, keyboard cut/copy/paste/undo, lasso filter confinement and clean PNG',flush=True)
    finally:
        p.context.close()


def run_keyboard(browser,html):
    p,err,blocked=opened(browser,html,'windows',(561,360))
    try:
        canvas=ctl(p,'Canvas')
        painted(p,'#145bdd',[(326,220),(360,220)])
        before=png(p)
        ctl(p,'SelectionBox').locator('summary').focus()
        ctl(p,'SelectionBox').locator('summary').press('Enter')
        ctl(p,'SelectRect').press('Space')
        expect(ctl(p,'SelectRect')).to_have_attribute('aria-pressed','true')
        canvas.press('Enter')
        for d in ['Right','Right','Down','Down']:
            canvas.press('Shift+Arrow'+d)
        canvas.press('Enter')
        expect(ctl(p,'SelectMove')).to_have_attribute('aria-pressed','true')
        canvas.press('Enter')
        for d in ['Right','Down','Right','Down','Right','Down','Right','Down','Right','Down']:
            canvas.press('Arrow'+d)
        canvas.press('Enter')
        assert pixel(p,380,255)==[20,91,221,255]
        assert pixel(p,345,220)[3]==0
        canvas.press('Control+z')
        assert png(p)==before

        # Escape clears selection, then closes the tools pane, then the dialog.
        canvas.press('Escape')
        expect(ctl(p,'SelectMove')).to_be_disabled()
        expect(ctl(p,'Dialog')).to_be_visible()
        canvas.press('Escape')
        expect(ctl(p,'SelectionBox')).not_to_have_attribute('open','')
        expect(ctl(p,'SelectionBox').locator('summary')).to_be_focused()
        p.keyboard.press('Escape')
        expect(ctl(p,'Dialog')).to_be_hidden()
        expect(p.locator('#noteFocus')).to_be_visible()
        assert not err and not blocked,(err,blocked)
        print('PASS Windows split at 561×360 keyboard-only select/move/undo/Escape',flush=True)
    finally:
        p.context.close()


def run_android(browser,html):
    p,err,blocked=opened(browser,html,'android',(320,570))
    try:
        cd=p.context.new_cdp_session(p)
        canvas=ctl(p,'Canvas')
        def touch(points,last='touchEnd'):
            canvas.scroll_into_view_if_needed()
            for i,point in enumerate(points):
                x,y=relative(p,*point)
                cd.send('Input.dispatchTouchEvent',{'type':'touchStart' if not i else 'touchMove',
                  'touchPoints':[{'x':x,'y':y}]})
            cd.send('Input.dispatchTouchEvent',{'type':last,'touchPoints':[]})

        # Three small strokes; the third one is inside the lasso bounding box
        # but outside the drawn triangle. It must not be cut or moved.
        ctl(p,'Color').fill('#8057dc')
        touch([(100,100),(126,100)])
        touch([(145,150),(175,150)])
        touch([(229,224),(260,224)])
        before=png(p)
        ctl(p,'SelectionBox').locator('summary').tap()
        ctl(p,'SelectLasso').tap()
        touch([(72,64),(278,64),(72,265),(72,64)])
        expect(ctl(p,'SelectMove')).to_have_attribute('aria-pressed','true')
        touch([(112,100),(294,162)],'touchCancel')
        assert png(p)==before
        touch([(112,100),(294,162)])
        assert pixel(p,112,100)[3]==0
        assert pixel(p,294,162)==[128,87,220,255]
        assert pixel(p,245,224)==[128,87,220,255], 'outside triangle moved'
        # Native Back deselects before leaving, without removing pixels.
        after=png(p)
        assert p.evaluate('window.__fnsBackNative()')
        expect(ctl(p,'SelectMove')).to_be_disabled()
        assert after==png(p)
        dialog=ctl(p,'Dialog')
        expect(dialog).to_be_visible()
        assert dialog.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert not err and not blocked,(err,blocked)
        print('PASS Android 320 px real touch lasso/move/cancel, triangle bounds and nested Back',flush=True)
    finally:
        p.context.close()


if __name__=='__main__':
    html=(Path(__file__).resolve().parents[2]/'assets/index.html').read_text('utf-8')
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or '/tmp/chromium', args=['--disable-gpu']) as browser:
            run_windows(browser,html)
            run_keyboard(browser,html)
            run_android(browser,html)
