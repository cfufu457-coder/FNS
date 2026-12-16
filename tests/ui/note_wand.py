"""Use production Wand/Flip controls and verify their exact pixel masks offline."""
from pathlib import Path
import os

from playwright.sync_api import sync_playwright,expect
from note_draw import opened,relative
from note_raster_tools import pixel
from note_selection import ctl,draw,png


def fill_regions(p, box_list):
    assert p.evaluate("""boxes=>fnsNoteDraw.editActive(img=>{
      for(const [x0,y0,x1,y1,r,g,b,a] of boxes){
        for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)img.data.set([r,g,b,a],(y*640+x)*4);
      }
    })""",box_list)


def tap(p, point):
    ctl(p,'Canvas').scroll_into_view_if_needed()
    p.mouse.click(*relative(p,*point))


def run_desktop(browser,html):
    p,err,blocked=opened(browser,html,'windows',(1280,800))
    try:
        ground=[25,120,59,255]
        a=[160,40,12,255]
        b=[171,45,13,255]
        fill_regions(p,[[0,70,200,89,*ground]])
        ctl(p,'LayerBox').locator('summary').click()
        ctl(p,'LayerAdd').click()
        ctl(p,'LayerBox').locator('summary').click()
        fill_regions(p,[[60,60,120,100,*a],[120,60,140,90,*b],[140,90,165,110,*a],
                        [170,63,190,86,*a],[80,70,90,82,0,0,0,0]])
        original=png(p)
        ctl(p,'SelectionBox').locator('summary').click()
        ctl(p,'SelectWand').click()
        slider=ctl(p,'WandTolerance')
        expect(slider).to_have_value('12')
        expect(slider).to_have_attribute('aria-valuetext','12%')
        slider.fill('0')
        tap(p,(95,85))
        expect(ctl(p,'SelectMove')).to_be_enabled()
        path=p.locator('#fnsNoteDrawSelectionOverlay .fns-selection-outline')
        shape=path.get_attribute('d')
        assert len(shape)>35 and len(shape)<500,shape # includes the hole contour
        assert p.evaluate("""() => fnsNoteDraw.editActive(im=>{
          for(let i=0;i<im.data.length;i+=4)if(im.data[i+3])im.data[i]=250;
        })""")
        assert pixel(p,95,85)==[250,40,12,255]
        assert pixel(p,130,80)==b and pixel(p,150,95)==a
        assert pixel(p,85,75)==ground
        ctl(p,'Undo').click()
        assert png(p)==original

        ctl(p,'SelectWand').click()
        tap(p,(95,85))
        shape=path.get_attribute('d')
        slider.fill('8') # Retunes the last seed without another click.
        assert path.get_attribute('d')!=shape
        expect(slider).to_have_attribute('aria-valuetext','8%')
        ctl(p,'SelectFlipH').click()
        assert pixel(p,69,67)==b and pixel(p,130,67)==a
        assert pixel(p,115,75)==ground and pixel(p,85,75)==a
        assert pixel(p,150,95)==a and pixel(p,178,75)==a
        ctl(p,'SelectFlipV').click()
        assert pixel(p,69,67)[3]==0 and pixel(p,69,92)==b
        assert pixel(p,115,84)==ground and pixel(p,150,95)==a
        twice=png(p)
        ctl(p,'Undo').click();ctl(p,'Undo').click()
        assert png(p)==original
        ctl(p,'Redo').click();ctl(p,'Redo').click()
        assert png(p)==twice
        ctl(p,'Undo').click();ctl(p,'Undo').click()
        assert png(p)==original

        ctl(p,'SelectMove').click()
        draw(p,[(70,80),(270,180)])
        assert pixel(p,70,80)==ground
        assert pixel(p,270,180)==a and pixel(p,330,180)==b
        assert pixel(p,285,175)[3]==0 # transparent hole remains a hole
        assert pixel(p,150,95)==a and pixel(p,178,75)==a
        ctl(p,'SelectCut').click()
        assert pixel(p,270,180)[3]==0
        ctl(p,'SelectPaste').click()
        assert pixel(p,282,192)==a and pixel(p,342,192)==b
        assert pixel(p,150,95)==a
        ctl(p,'Undo').click();ctl(p,'Undo').click();ctl(p,'Undo').click()
        assert png(p)==original
        assert not err and not blocked,(err,blocked)
        print('PASS desktop exact Wand, live tolerance retune, disconnected islands and holes, two raster flips, move/cut/paste, Undo/Redo',flush=True)
    finally:
        p.context.close()


def run_keyboard(browser,html):
    p,err,blocked=opened(browser,html,'windows',(561,360))
    try:
        a=[128,47,215,255]
        fill_regions(p,[[310,191,326,208,*a],[326,201,333,208,*a],[345,214,363,235,*a]])
        original=png(p)
        ctl(p,'SelectionBox').locator('summary').press('Enter')
        ctl(p,'SelectWand').press('Space')
        ctl(p,'Canvas').press('Enter')
        expect(ctl(p,'SelectMove')).to_be_enabled()
        ctl(p,'Canvas').press('Control+x')
        assert pixel(p,320,200)[3]==0 and pixel(p,355,222)==a
        ctl(p,'Canvas').press('Control+z')
        assert png(p)==original
        assert not err and not blocked,(err,blocked)
        print('PASS 561×360 keyboard Wand, internal cut and Undo',flush=True)
    finally:
        p.context.close()


def run_touch(browser,html):
    p,err,blocked=opened(browser,html,'android',(320,570))
    try:
        a=[37,108,205,255]
        fill_regions(p,[[95,110,175,185,*a],[250,112,330,186,*a]])
        ctl(p,'SelectionBox').locator('summary').tap()
        ctl(p,'SelectWand').tap()
        canvas=ctl(p,'Canvas')
        cd=p.context.new_cdp_session(p)
        def touch(points,last='touchEnd'):
            canvas.scroll_into_view_if_needed()
            for i,point in enumerate(points):
                x,y=relative(p,*point)
                cd.send('Input.dispatchTouchEvent',{'type':'touchStart' if not i else 'touchMove',
                  'touchPoints':[{'x':x,'y':y}]})
            cd.send('Input.dispatchTouchEvent',{'type':last,'touchPoints':[]})
        touch([(120,135)],'touchCancel')
        expect(ctl(p,'SelectMove')).to_be_disabled()
        touch([(120,135),(300,150)]) # a wand drag must not sample a new seed
        expect(ctl(p,'SelectMove')).to_be_disabled()
        touch([(120,135)])
        expect(ctl(p,'SelectMove')).to_be_enabled()
        ctl(p,'SelectMove').tap()
        touch([(120,135),(300,250)])
        assert pixel(p,120,135)[3]==0 and pixel(p,300,250)==a
        assert pixel(p,292,150)==a # same color, disconnected island
        ctl(p,'Undo').tap()
        assert pixel(p,120,135)==a and pixel(p,300,250)[3]==0
        assert ctl(p,'Dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        assert not err and not blocked,(err,blocked)
        print('PASS 320px Android touch Wand tap/cancel/drag-ignore, move and Undo',flush=True)
    finally:
        p.context.close()


def run_dense(browser,html):
    p,err,blocked=opened(browser,html,'windows',(1280,800))
    try:
        # Many one-pixel holes: exact mask stays bounded even though rendering
        # an SVG subpath around every hole would be unnecessarily expensive.
        assert p.evaluate("""fnsNoteDraw.editActive(im=>{
          for(let y=0;y<400;y++)for(let x=0;x<640;x++){
            im.data.set(x%2 && y%2?[255,0,0,255]:[0,0,0,255],(y*640+x)*4);
          }
        })""")
        ctl(p,'SelectionBox').locator('summary').click()
        ctl(p,'SelectWand').click()
        # This region can be sampled from the keyboard's exact even coordinates.
        ctl(p,'Canvas').press('Enter')
        path=p.locator('#fnsNoteDrawSelectionOverlay .fns-selection-outline').get_attribute('d')
        assert path=='M0 0H640V400H0Z',path[:100]
        expect(ctl(p,'Status')).to_be_visible()
        ctl(p,'SelectClear').click()
        assert pixel(p,320,200)[3]==0 and pixel(p,321,201)==[255,0,0,255]
        assert not err and not blocked,(err,blocked)
        print('PASS maximal 640×400 Wand, bounded outline, exact interior holes despite simplification',flush=True)
    finally:
        p.context.close()


if __name__=='__main__':
    html=(Path(__file__).resolve().parents[2]/'assets/index.html').read_text('utf-8')
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or '/tmp/chromium', args=['--disable-gpu']) as browser:
            run_desktop(browser,html)
            run_keyboard(browser,html)
            run_touch(browser,html)
            run_dense(browser,html)
