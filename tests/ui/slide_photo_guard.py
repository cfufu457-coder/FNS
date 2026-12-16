"""Bounded local slides and image-import race checks against actual FNS UI."""
import base64
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from studio import mount,tap


def run(browser,html,host,dims):
    p,err,blocked=mount(browser,dims,host,html)
    q=p.locator
    try:
        p.evaluate("enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true)")
        q('#fnsNoteEditorMode').select_option('presentation')
        expect(q('#fnsPresentation')).to_be_visible()
        original=p.evaluate('focusNote.html')
        title=q('#fnsSlideTitle');body=q('#fnsSlideBody');photo=q('#fnsSlidePhoto')
        status=q('#fnsSlideStatus');chooser=q('#fnsSlidePhotoChoose');layout=q('#fnsSlideLayout')
        expect(layout).to_have_accessible_name('Макет')
        title.fill('Портфолио 🎨');body.fill('Первый кадр. '+ 'Заметка. '*90)
        expect(q('#fnsSlideLongHint')).to_be_visible()
        q('#fnsSlideBackground').select_option('#f5eddb')
        assert q('#fnsSlideCard').evaluate("el=>[el.style.getPropertyValue('--ps-slide-bg'),el.style.getPropertyValue('--ps-slide-fg')]")==['#f5eddb','#000000']
        custom=q('#fnsSlideBackgroundCustom')
        expect(custom).to_have_accessible_name('Свой цвет')
        expect(custom).to_have_value('#f5eddb')
        custom.fill('#193344')
        expect(q('#fnsSlideBackground')).to_have_value('#193344')
        assert p.evaluate("fnsSlides.read(focusNote)[0].background")=="#193344"
        png=p.evaluate("""() => {
          const c=document.createElement('canvas');c.width=1500;c.height=1000;
          const x=c.getContext('2d');x.fillStyle='#063d58';x.fillRect(0,0,c.width,c.height);
          x.fillStyle='#fa9f49';x.fillRect(150,90,720,540);return c.toDataURL('image/png').split(',')[1];
        }""")
        img=base64.b64decode(png)
        def upload(filename,data,mime):
            with p.expect_file_chooser() as requested:
                (chooser.tap if host=='android' else chooser.click)()
            requested.value.set_files({'name':filename,'mimeType':mime,'buffer':data})

        upload('Local artwork.png',img,'image/png')
        expect(layout).to_have_value('image-right')
        expect(status).to_have_text('Фото добавлено')
        source=photo.get_attribute('src')
        assert source.startswith('data:image/jpeg;base64,') and len(source)<=200000
        assert photo.evaluate('async e=>{await e.decode();return [e.naturalWidth,e.naturalHeight]}')==[960,640]
        tap(p,'#fnsSlideDuplicate')
        expect(q('#fnsSlidePosition')).to_have_text('2 / 2')
        title.fill('Независимая копия')
        layout.select_option('title')
        expect(photo).to_be_hidden()
        expect(q('#fnsSlideLongHint')).to_be_hidden()
        before=p.evaluate('fnsSlides.read(focusNote)')
        assert [x['title'] for x in before]==['Портфолио 🎨','Независимая копия']
        assert before[0]['image']==before[1]['image']==source and before[0]['body']==before[1]['body']
        exports=p.evaluate('fnsSlides.exportNotes(focusNote)')
        fields={'title','html','layout','background','presentation'}
        assert set(exports[0])==fields|{'image'} and set(exports[1])==fields,exports
        assert all(x['presentation'] and '<img' not in x['html'] for x in exports)
        assert exports[0]['image']==source and not exports[1]['html']
        layout.select_option('image-left')
        q('#fnsSlidePhotoRemove').click()
        expect(q('#fnsSlidePhotoEmpty')).to_be_visible()
        assert p.evaluate('fnsSlides.read(focusNote)[0].image')==source
        upload('Bogus.png',b'This is not a raster file','image/png')
        expect(status).to_contain_text('Не удалось открыть фото')
        assert not p.evaluate('fnsSlides.read(focusNote)[1].image')

        # Interrupt at the first header read. A chooser started in slide 2
        # must not overwrite slide 1 (nor finish in now-inactive slide 2).
        p.evaluate("""() => {
          const orig=Blob.prototype.arrayBuffer;
          Blob.prototype.arrayBuffer=function(){
            const file=this;
            return new Promise(done=>{window.qaReleasePhoto=()=>orig.call(file).then(done);});
          };
          window.qaRestoreBlob=()=>{Blob.prototype.arrayBuffer=orig;return qaReleasePhoto();};
        }""")
        upload('Stale.png',img,'image/png')
        p.wait_for_function("typeof qaReleasePhoto==='function'")
        expect(q('#fnsSlideDesign')).to_have_attribute('aria-busy','true')
        tap(p,'[data-slide-index="0"]')
        p.evaluate('qaRestoreBlob()')
        expect(q('#fnsSlideDesign')).to_have_attribute('aria-busy','false')
        assert photo.get_attribute('src')==source
        assert not p.evaluate('fnsSlides.read(focusNote)[1].image')
        q('#fnsNoteEditorMode').select_option('document')
        assert p.evaluate('focusNote.html')==original
        q('#fnsNoteEditorMode').select_option('presentation')
        expect(title).to_have_value('Портфолио 🎨')
        p.evaluate('flushDb()')
        stored=p.evaluate('qaWorkspace.boards[0].notes[0]')
        assert stored['html']==original and stored['slides'][0]['image']==source and 'image' not in stored['slides'][1]
        if host=='windows':
            # Fill the isolated in-memory test workspace to 512 UTF-8 bytes
            # under the real cap. Cyrillic rejects UTF-16 length shortcuts.
            p.evaluate("""() => {
              db.qaSpaceProbe='';
              const room=FNS_MAX_BYTES-new Blob([JSON.stringify(db)]).size;
              db.qaSpaceProbe='Ж'.repeat(Math.floor((room-512)/2));
              window.qaRevision=revision;
            }""")
            tap(p,'#fnsSlideDuplicate')
            expect(status).to_contain_text('не хватает места')
            assert p.evaluate('revision===qaRevision && focusNote.slides.length===2')
            tap(p,'[data-slide-index="1"]')
            upload('Too full.png',img,'image/png')
            expect(status).to_contain_text('не хватает места')
            assert p.evaluate('revision===qaRevision && !focusNote.slides[1].image')
            p.evaluate('delete db.qaSpaceProbe')
        assert not err and not blocked,(err,blocked)
        print(f'PASS {host} {dims}: full local photo conversion/replace safety, metadata duplicate, title-only export, colour editor and destination guard')
    finally:
        p.context.close()


if __name__=='__main__':
    src=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/'assets/index.html'
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu']) as browser:
            for host,dims in [('windows',(1280,800)),('linux',(561,575)),('android',(390,844))]:
                run(browser,src.read_text(encoding='utf-8'),host,dims)
