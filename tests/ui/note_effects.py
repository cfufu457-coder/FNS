"""End-to-end raster effect controls: active layer only, undo, state reset."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from note_draw import opened, pointer
from note_raster_tools import pixel


def run(browser,html):
    p,err,blocked=opened(browser,html,'windows',(1280,800))
    l=p.locator
    try:
        # Seed via actual drawing, not browser-side data mutation.
        l('#fnsNoteDrawColor').fill('#cc3300')
        l('#fnsNoteDrawShape').select_option('rect')
        l('#fnsNoteDrawShapeFill').check()
        pointer(p,[(55,65),(145,170)])
        l('#fnsNoteDrawLayerBox summary').click()
        l('#fnsNoteDrawLayerAdd').click()
        expect(l('#fnsNoteDrawLayerSelect')).to_have_value('1')
        l('#fnsNoteDrawColor').fill('#5598c0')
        pointer(p,[(305,155),(420,240)])
        l('#fnsNoteDrawLayerBox summary').click()
        expect(l('#fnsNoteDrawFilterBox')).not_to_have_attribute('open','')
        l('#fnsNoteDrawFilterBox summary').click()
        expect(l('#fnsNoteDrawEffectAmount')).to_be_hidden()
        expect(l('#fnsNoteDrawEffectAlpha')).to_be_hidden()
        l('#fnsNoteDrawEffect').select_option('invert')
        l('#fnsNoteDrawEffectApply').click()
        assert pixel(p,350,185)==[170,103,63,255]
        assert pixel(p,94,105)==[204,51,0,255]
        assert pixel(p,235,210)==[0,0,0,0]
        l('#fnsNoteDrawUndo').click()
        assert pixel(p,350,185)==[85,152,192,255]
        l('#fnsNoteDrawRedo').click()
        assert pixel(p,350,185)==[170,103,63,255]

        l('#fnsNoteDrawEffect').select_option('brightness')
        expect(l('#fnsNoteDrawEffectAmount')).to_have_value('15')
        l('#fnsNoteDrawEffectAmount').fill('0')
        l('#fnsNoteDrawEffectApply').click()
        assert pixel(p,350,185)==[170,103,63,255]
        # An identity filter must not consume an undo step.
        l('#fnsNoteDrawUndo').click()
        assert pixel(p,350,185)==[85,152,192,255]
        # Stroke outlines extend beyond the shape coordinates, so find
        # the first actual covered pixel of the upper layer's test shape.
        edge = next(x for x in range(285,325) if pixel(p,x,205)[3]) - 1
        assert pixel(p,edge,205)[3]==0
        l('#fnsNoteDrawEffect').select_option('blur')
        expect(l('#fnsNoteDrawEffectAlpha')).to_be_checked()
        l('#fnsNoteDrawEffectApply').click()
        assert pixel(p,edge,205)[3]==0
        l('#fnsNoteDrawEffectAlpha').uncheck()
        l('#fnsNoteDrawEffectApply').click()
        assert 0<pixel(p,edge,205)[3]<255
        l('#fnsNoteDrawUndo').click()
        assert pixel(p,edge,205)[3]==0
        l('#fnsNoteDrawInsert').click()
        expect(l('#nfEditor figure img')).to_have_count(1)
        p.evaluate('window.fnsNoteDraw.open()')
        assert not l('#fnsNoteDrawFilterBox').evaluate('n=>n.open')
        expect(l('#fnsNoteDrawEffect')).to_have_value('grayscale')
        assert not err and not blocked, (err,blocked)
        print('PASS: actual note filters are active-layer only, transparent, undoable, and reset on reopening',flush=True)
    finally:
        p.context.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        try:
            run(browser,(Path(__file__).resolve().parents[2]/'assets/index.html').read_text())
        finally:
            browser.close()
