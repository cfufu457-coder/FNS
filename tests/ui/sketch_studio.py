"""Vector tools with actual rendered geometry, mouse and emulated touch."""
import argparse, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from studio import mount,tap,take

def run(b,html,host,dims,shots):
    p,errors,blocked=mount(b,dims,host,html)
    try:
        p.evaluate("enterBoard(db.boards[0])")
        expect(p.locator('#fnsSketchTools')).to_be_visible()
        tools=p.locator('#fnsSketchTools .sketch-tool-row')
        expect(tools).to_be_hidden()
        tap(p,'[data-sketch=tool]')
        expect(tools).to_be_visible()
        tap(p,'[data-sketch=tool]')
        expect(tools).to_be_hidden()
        tap(p,'[data-sketch=tool]')
        tap(p,'[data-sketch=pen]')
        r=p.locator('#wrap').bounding_box()
        x,y=120,r['y']+235
        touch=p.context.new_cdp_session(p) if host=='android' else None
        def draw(pts):
            if touch:
                touch.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':pts[0][0],'y':pts[0][1],'id':1}]})
                for a,c in pts[1:]:
                    touch.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':a,'y':c,'id':1}]})
                touch.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            else:
                p.mouse.move(*pts[0]);p.mouse.down()
                for a,c in pts[1:]: p.mouse.move(a,c,steps=6)
                p.mouse.up()
        draw([(x,y),(x+18,y-25),(x+40,y+8),(x+65,y-26)])
        expect(p.locator('#fnsSketchLayer path')).to_have_count(1)
        # Second press turns a tool off; dragging the canvas does not draw.
        tap(p,'[data-sketch=pen]')
        expect(p.locator('[data-sketch=pen]')).to_have_attribute('aria-pressed','false')
        draw([(x,y+90),(x+23,y+93)])
        expect(p.locator('#fnsSketchLayer path')).to_have_count(1)
        p.locator('#fnsSketchColor').fill('#91d7bd')
        tap(p,'[data-sketch=rect]')
        draw([(x+13,y+20),(x+92,y+97)])
        assert p.evaluate("fnsSketch.current().map(x=>x.type)") == ['pen','rect']
        tap(p,'[data-sketch=ellipse]')
        draw([(x+89,y+89),(x+157,y+151)])
        assert p.evaluate("fnsSketch.current()[2].color")=='#91d7bd'
        take(p,shots,host+'-'+str(dims[0])+'-drawing')
        tap(p,'[data-sketch=undo]')
        assert p.evaluate("fnsSketch.current().length")==2
        tap(p,'[data-sketch=redo]')
        assert p.evaluate("fnsSketch.current().length")==3
        tap(p,'[data-sketch=select]')
        before=p.evaluate("fnsSketch.current()[1].points")
        draw([(x+13,y+20),(x+25,y+52)])
        assert p.evaluate("fnsSketch.current()[1].points")!=before
        tap(p,'[data-sketch=erase]')
        draw([(x+157,y+120),(x+158,y+121)])
        assert p.evaluate("fnsSketch.current().map(s=>s.type)") == ['pen','rect']
        p.evaluate('flushDb()')
        snap=p.evaluate('qaWorkspace')
        assert len(snap['boards'][0]['sketch'])==2
        assert snap['boardLinks']==[['b1','b2']]
        p.evaluate('exportBoard()')
        p.wait_for_function("()=>qaRequests.some(q=>q.cmd==='export')")
        assert p.evaluate("qaRequests.find(q=>q.cmd==='export').data.content.board.sketch.length")==2
        p.evaluate("enterBoard(db.boards[1])")
        assert p.evaluate("fnsSketch.current().length")==0
        p.evaluate("enterBoard(db.boards[0])")
        expect(p.locator('#fnsSketchLayer path')).to_have_count(1)
        expect(p.locator('#fnsSketchLayer rect')).to_have_count(1)
        assert not errors,errors
        assert not blocked,blocked
        print('PASS',host,dims,'drawing, tool toggle, shapes, move, erase, undo/redo, export, board isolation')
    finally:
        p.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('html',type=Path)
    ap.add_argument('--shots',type=Path)
    p=ap.parse_args()
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-gpu']) as b:
            for host,dims in [('windows',(1366,820)),('android',(390,844)),('android',(320,568))]:
                run(b,p.html.read_text(),host,dims,p.shots)
