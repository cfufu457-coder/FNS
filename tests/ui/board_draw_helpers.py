"""Board eyedropper and symmetric Pen gestures in the shipped renderer.

CHROMIUM=/path/to/chrome python3 tests/ui/board_draw_helpers.py [assets/index.html]
Synthetic originals only; Windows/Android are renderer transport modes.
"""
import base64
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from abr_import import make_abr, pick, N
from studio import mount, tap


BASE='#2189e8'
UPPER='#f742a9'
MASK=bytes(255 if 3<=x<=5 and 2<=y<=6 else 0 for y in range(N) for x in range(N))
FLIP=b''.join(MASK[i:i+N][::-1] for i in range(0,len(MASK),N))


def run(browser,html,host,dims):
    p,err,blocked=mount(browser,dims,host,html)
    v=p.locator
    touch=p.context.new_cdp_session(p) if host=='android' else None
    press=lambda s:tap(p,s)
    click=lambda xy:(p.touchscreen.tap if touch else p.mouse.click)(*xy)
    color=v('#fnsSketchColor')
    guide=v('#fnsSketchMirrorAxis')
    picker=v('[data-sketch=dropper]')
    status=v('#fnsSketchTools .sketch-status')
    current=lambda:p.evaluate('fnsSketch.current()')
    def gesture(points, cancel=False, pressure=False, before_end=None):
        if touch:
            for i,(x,y) in enumerate(points):
                touch.send('Input.dispatchTouchEvent',{'type':'touchStart' if i==0 else 'touchMove',
                    'touchPoints':[{'id':24,'x':x,'y':y}]})
            if before_end:before_end()
            touch.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
        elif pressure or cancel:
            for i,pt in enumerate(points):
                p.evaluate("""([type,p,pressure])=>{
                    wrap.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',
                    pointerId:23,clientX:p[0],clientY:p[1],pressure,button:0,buttons:1}));
                }""",['pointerdown' if i==0 else 'pointermove',pt,[.19,.47,.91][min(i,2)]])
            if before_end:before_end()
            p.evaluate("""([cancel,p])=>wrap.dispatchEvent(new PointerEvent(cancel?'pointercancel':'pointerup',
              {bubbles:true,cancelable:true,pointerType:'pen',pointerId:23,clientX:p[0],clientY:p[1],button:0}))""",[cancel,points[-1]])
        else:
            p.mouse.move(*points[0]);p.mouse.down()
            for pt in points[1:]:p.mouse.move(*pt,steps=4)
            if before_end:before_end()
            p.mouse.up()

    try:
        # Clean test board avoids accidental hit targets covered by note cards.
        p.evaluate('db.boards[0].notes=[];db.boards[0].links=[];enterBoard(db.boards[0])')
        expect(v('#wrap')).to_be_visible()
        expect(guide).to_be_hidden()
        press('[data-sketch=tool]')
        assert picker.get_attribute('aria-keyshortcuts')=='I'
        expect(picker).to_have_accessible_name('Пипетка: цвет рисунка')
        box=v('#wrap').bounding_box()
        x=round(box['x']+box['width']/2)
        y=round(box['y']+box['height']*.57)
        # Empty workspace feedback must not change ink or exit the tool.
        press('[data-sketch=dropper]');click((x,y))
        expect(status).to_have_text('Здесь нет видимого рисунка.')
        expect(picker).to_have_attribute('aria-pressed','true')
        expect(color).to_have_value('#ffd27e')
        press('[data-sketch=rect]')
        color.fill(BASE)
        press('[data-sketch=brush]')
        v('#fnsSketchFill').check()
        press('[data-sketch=brush]')
        gesture([(x-37,y-40),(x+40,y+34)])
        assert current()[0]['fill'] is True
        press('[data-sketch=layers]');press('#fnsSketchLayerAdd')
        press('[data-sketch=brush]')
        pick(p,'Local QA.abr',make_abr(6,1,[(MASK,False)]))
        p.wait_for_function('!!fnsSketch.currentStamp()')
        expect(v('[data-sketch=pen]')).to_have_attribute('aria-pressed','true')
        color.fill(UPPER);v('#fnsSketchWidth').press('End')
        press('[data-sketch=brush]');click((x,y))
        initial=current()
        assert len(initial)==2 and initial[1]['layer']==1
        expect(v('#fnsSketchLayer .sketch-abr-stroke')).to_have_count(1)

        # Real mask top-left is opaque; its box has a transparent opposite half.
        color.fill('#456789');press('[data-sketch=dropper]');click((x-8,y-7))
        expect(color).to_have_value(UPPER)
        expect(v('[data-sketch=pen]')).to_have_attribute('aria-pressed','true')
        press('[data-sketch=dropper]');click((x+8,y+7))
        expect(color).to_have_value(BASE)
        expect(status).to_have_text('Цвет рисунка: '+BASE.upper())
        press('[data-sketch=layers]');press('#fnsSketchLayerVisibility');press('[data-sketch=layers]')
        press('[data-sketch=dropper]');click((x-8,y-7))
        expect(color).to_have_value(BASE)
        assert current()[1]==initial[1]
        press('[data-sketch=layers]');press('#fnsSketchLayerVisibility');press('[data-sketch=layers]')
        if touch:
            press('[data-sketch=dropper]')
        else:
            p.keyboard.press('i')
        gesture([(x-8,y-7),(x-34,y-25)])
        expect(picker).to_have_attribute('aria-pressed','true')
        expect(color).to_have_value(BASE)
        assert current()==initial

        press('[data-sketch=brush]')
        mirror=v('#fnsSketchMirror')
        expect(mirror).to_have_accessible_name('Зеркальное перо')
        mirror.check()
        expect(guide).to_be_visible()
        axis=p.evaluate("Math.round(toBoard({clientX:wrap.getBoundingClientRect().left+wrap.clientWidth/2,clientY:0})[0])")
        original_guide_x=guide.bounding_box()['x']
        press('[data-sketch=brush]')
        if not touch:
            p.evaluate('panX+=24;applyView()')
            p.wait_for_function("x=>Math.abs(document.getElementById('fnsSketchMirrorAxis').getBoundingClientRect().x-x-24)<1",arg=original_guide_x)
        gx=round(guide.bounding_box()['x'])
        pts=[(gx-58,y+57),(gx-52,y+75),(gx-41,y+89)]
        preview=v('#fnsSketchLayer > g:nth-child(2) image.sketch-abr-stroke')
        def previewing():
            expect(preview).to_have_count(2)
            assert current()==initial
        gesture(pts,pressure=not touch,before_end=previewing)
        model=current()
        assert len(model)==4
        a,b=model[-2:]
        assert a['layer']==b['layer']==1
        assert all(g[0]+h[0]==axis*2 and g[1]==h[1] for g,h in zip(a['points'],b['points']))
        assert len(a['points'])==len(b['points'])>=2
        assert base64.b64decode(a['stamp']['a'])==MASK and base64.b64decode(b['stamp']['a'])==FLIP
        if not touch:
            assert a['pressure']==b['pressure'] and a['pressure'][0]==19 and max(a['pressure'])==91
        assert not any('mirror' in key.lower() for s in model for key in s)
        expect(preview).to_have_count(0)
        press('[data-sketch=undo]');assert current()==initial
        press('[data-sketch=redo]');assert current()==model
        gesture(pts,cancel=True,pressure=not touch)
        assert current()==model
        expect(preview).to_have_count(0)
        p.evaluate('flushDb()')
        assert p.evaluate('qaWorkspace.boards[0].sketch')==model
        p.evaluate('enterBoard(db.boards[1])')
        expect(guide).to_be_hidden();expect(mirror).not_to_be_checked()
        p.evaluate('enterBoard(db.boards[0])')
        expect(guide).to_be_hidden();expect(mirror).not_to_be_checked()
        assert current()==model
        assert not err and not blocked,(err,blocked)
        print(f'PASS {host} {dims}: visible/hidden vector and ABR alpha pick, anchored mirror, matching pressure, one-step undo/redo, cancel and saved legacy stroke shape',flush=True)
    finally:
        p.context.close()


if __name__=='__main__':
    src=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/'assets/index.html'
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-gpu']) as browser:
            for host,dims in [('windows',(1280,800)),('windows',(561,575)),('android',(320,568))]:
                run(browser,src.read_text(encoding='utf-8'),host,dims)
