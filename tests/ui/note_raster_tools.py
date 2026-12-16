"""Actual note-canvas UI: closed fill, eye dropper, mirrored ink and layers."""
from pathlib import Path
import os

from playwright.sync_api import sync_playwright,expect
from note_draw import opened, relative, pointer


def pixel(page,x,y):
    return page.locator('#fnsNoteDrawCanvas').evaluate(
        "(c,[x,y])=>[...c.getContext('2d').getImageData(x,y,1,1).data]",[x,y])


def run(browser,html):
    p,err,blocked=opened(browser,html,'windows',(1280,800))
    l=p.locator
    try:
        canvas=l('#fnsNoteDrawCanvas')
        l('#fnsNoteDrawColor').fill('#000000')
        pointer(p,[(130,95),(220,95),(220,190),(130,190),(130,95)])
        l('#fnsNoteDrawFill').click()
        l('#fnsNoteDrawColor').fill('#cc3300')
        p.mouse.click(*relative(p,175,145))
        assert pixel(p,175,145)==[204,51,0,255]
        assert pixel(p,80,40)==[0,0,0,0]
        l('#fnsNoteDrawEyedropper').click()
        l('#fnsNoteDrawColor').fill('#136be1')
        p.mouse.click(*relative(p,175,145))
        expect(l('#fnsNoteDrawColor')).to_have_value('#cc3300')
        l('#fnsNoteDrawUndo').click()
        assert pixel(p,175,145)==[0,0,0,0]
        l('#fnsNoteDrawRedo').click()
        assert pixel(p,175,145)==[204,51,0,255]

        l('#fnsNoteDrawLayerBox summary').click()
        l('#fnsNoteDrawLayerAdd').click()
        expect(l('#fnsNoteDrawLayerSelect')).to_have_value('1')
        l('#fnsNoteDrawPen').click()
        l('#fnsNoteDrawColor').fill('#2255ff')
        l('#fnsNoteDrawMirror').check()
        pointer(p,[(125,240),(160,240),(210,240)])
        assert pixel(p,170,240)[2]==255 and pixel(p,470,240)[2]==255
        l('#fnsNoteDrawLayerVisibility').click()
        assert pixel(p,170,240)[3]==0 and pixel(p,175,145)==[204,51,0,255]
        l('#fnsNoteDrawLayerVisibility').click()
        assert pixel(p,470,240)[2]==255
        l('#fnsNoteDrawLayerDown').click()
        expect(l('#fnsNoteDrawLayerSelect')).to_have_value('0')
        l('#fnsNoteDrawLayerOpacity').fill('50')
        assert pixel(p,170,240)[3] in range(125,132)
        l('#fnsNoteDrawLayerBlend').select_option('multiply')
        l('#fnsNoteDrawLayerBox summary').click()
        l('#fnsNoteDrawMirror').uncheck()
        l('#fnsNoteDrawShape').select_option('rect')
        l('#fnsNoteDrawShapeFill').check()
        l('#fnsNoteDrawColor').fill('#00dd22')
        pointer(p,[(315,340),(395,375)])
        rgba=pixel(p,355,355)
        assert rgba[0]==0 and rgba[1]>=220 and rgba[3] in range(125,132),rgba
        l('#fnsNoteDrawUndo').click()
        assert pixel(p,355,355)[3]==0
        l('#fnsNoteDrawRedo').click()
        assert pixel(p,355,355)[3]>0
        l('#fnsNoteDrawInsert').click()
        expect(l('#nfEditor figure img')).to_have_count(1)
        assert not err and not blocked,(err,blocked)
        print('PASS: raster fill confined by line, pipette, Undo/Redo, symmetric brush, layer show/order/opacity and composed PNG')
    finally:
        p.context.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        try:
            run(browser,(Path(__file__).resolve().parents[2]/'assets/index.html').read_text())
        finally:
            browser.close()
