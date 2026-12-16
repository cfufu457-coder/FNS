"""Rich FNS slides, read-only playback and optional real native PowerPoint export."""
import argparse
import hashlib
import re
import struct
from pathlib import Path
from tempfile import TemporaryDirectory
import zlib

from playwright.sync_api import expect, sync_playwright
from studio import mount, state

HEAD = ['Финальный титульный', 'Левое фото', 'Правое фото']
LEFT_TEXT = 'Текст первого <tag> & символы'
RIGHT_TEXT = 'Копия редактируется отдельно'
DOC_SECRET = 'Исходный документ остаётся только в документе'
TITLE_BODY = 'Скрытый текст титульного слайда'
LEFT_BG,RIGHT_BG = '#17233b','#e3d8b7'


def png(w=96,h=64):
    def chunk(tag, raw):
        return struct.pack('>I',len(raw))+tag+raw+struct.pack('>I', zlib.crc32(tag+raw))
    row=lambda y: b'\x00' + b''.join(bytes(((x*3)%256,(y*5)%256,155)) for x in range(w))
    body=b''.join(row(y) for y in range(h))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))
            +chunk(b'IDAT',zlib.compress(body))+chunk(b'IEND',b''))


def press(p,selector):
    loc=p.locator(selector)
    if p.evaluate('window.fnsWin.platform')=='android':
        loc.tap()
    else:
        loc.click()


def choose(p, file):
    with p.expect_file_chooser() as picker:
        press(p,'#fnsSlidePhotoChoose')
    picker.value.set_files(file)


def titles(p,want):
    expect(p.locator('#fnsSlideList .ps-slide-title')).to_have_text(want)


def open_first(p):
    p.wait_for_function('()=>started===true')
    p.evaluate('enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true)')


def fill_and_save(p,durable=True):
    l=p.locator
    open_first(p)
    mode=l('#fnsNoteEditorMode')
    original=l('#nfEditor')
    expect(mode).to_have_value('document')
    original.fill(DOC_SECRET)
    document=original.inner_html()
    mode.select_option('presentation')
    expect(original).to_be_hidden()
    title,body=l('#fnsSlideTitle'),l('#fnsSlideBody')
    title.fill(HEAD[1]);body.fill(LEFT_TEXT)
    l('#fnsSlideLayout').select_option('image-left')
    l('#fnsSlideBackground').select_option(LEFT_BG)
    file={'name':'local-colors.png','mimeType':'image/png','buffer':png()}
    choose(p,file)
    photo=l('#fnsSlidePhoto')
    expect(photo).to_be_visible()
    saved_src=photo.get_attribute('src')
    assert saved_src.startswith('data:image/jpeg;base64,') and len(saved_src)<=200_000
    assert photo.evaluate('async n=>{await n.decode();return[n.naturalWidth,n.naturalHeight]}')==[96,64]

    unsupported={'name':'not-supported.svg','mimeType':'image/svg+xml',
                 'buffer':b'<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8" /></svg>'}
    # Replacing a working photo with an unaccepted local file must not lose it.
    choose(p,unsupported)
    expect(l('#fnsSlideStatus')).to_contain_text(re.compile('Не удалось|Could not'))
    expect(photo).to_have_attribute('src',saved_src)

    press(p,'#fnsSlideDuplicate')
    titles(p,[HEAD[1],HEAD[1]])
    expect(l('#fnsSlideList button').nth(1)).to_have_attribute('aria-current','true')
    expect(l('#fnsSlideLayout')).to_have_value('image-left')
    expect(l('#fnsSlideBackground')).to_have_value(LEFT_BG)
    expect(photo).to_have_attribute('src',saved_src)
    title.fill(HEAD[2]);body.fill(RIGHT_TEXT)
    l('#fnsSlideLayout').select_option('image-right')
    l('#fnsSlideBackgroundCustom').fill(RIGHT_BG)
    press(p,'#fnsSlidePhotoRemove')
    expect(photo).to_be_hidden()
    # Removing a duplicate's image must not remove the first slide's image.
    press(p,'#fnsSlideList button[data-slide-index="0"]')
    expect(photo).to_have_attribute('src',saved_src)
    expect(body).to_have_value(LEFT_TEXT)
    expect(l('#fnsSlideBackground')).to_have_value(LEFT_BG)
    press(p,'#fnsSlideList button[data-slide-index="1"]')
    expect(photo).to_be_hidden()
    choose(p,file)
    expect(photo).to_be_visible()
    saved_right=photo.get_attribute('src')
    assert saved_right.startswith('data:image/jpeg;base64,')

    press(p,'#fnsSlideAdd')
    title.fill(HEAD[0]);body.fill(TITLE_BODY)
    choose(p,{'name':'hidden-title-photo.png','mimeType':'image/png','buffer':png(80,40)})
    expect(photo).to_be_visible()
    hidden_image=photo.get_attribute('src')
    l('#fnsSlideLayout').select_option('title')
    press(p,'#fnsSlideUp');press(p,'#fnsSlideUp')
    titles(p,HEAD)
    mode.select_option('document')
    expect(original).to_be_visible()
    assert original.inner_html()==document
    mode.select_option('presentation')
    titles(p,HEAD)
    p.evaluate('flushDb()')
    slides=p.evaluate('focusNote.slides')
    assert [s['layout'] for s in slides]==['title','image-left','image-right'],slides
    assert slides[1]['background']==LEFT_BG and slides[2]['background']==RIGHT_BG
    assert slides[1]['image']==saved_src and slides[2]['image']==saved_right
    assert slides[0]['body']==TITLE_BODY and slides[0]['image']==hidden_image
    assert p.evaluate('focusNote.html')==document

    if durable:
        parsed=p.evaluate("""() => {
          const wrapped=makeWorkspace(), restored=browserBoards(wrapped,transferVersion(wrapped));
          return restored.boards[0].notes[0];
        }""")
        assert parsed['slides']==slides and parsed['html']==document
    # The unmounted document and slide editor may not bleed into another note.
    p.evaluate('closeNoteFocus(true);openNoteFocus(state.notes[1],true)')
    expect(mode).to_have_value('document')
    expect(l('#fnsPresentation')).to_be_hidden()
    assert DOC_SECRET not in original.inner_text()
    p.evaluate('closeNoteFocus(true);openNoteFocus(state.notes[0],true)')
    titles(p,HEAD)
    return slides,document


def view_only(p):
    l=p.locator
    before=p.evaluate('()=>({revision,slides:JSON.stringify(focusNote.slides),html:focusNote.html})')
    current=l('#fnsSlideList button[aria-current="true"]').get_attribute('data-slide-index')
    press(p,'#fnsSlideShow')
    show=l('#fnsSlideShowDialog')
    frame=l('#fnsSlideShowFrame')
    expect(show).to_be_visible()
    assert show.evaluate('el=>el.open&&el.matches(":modal")')
    expect(show.locator('input, textarea, [contenteditable="true"]')).to_have_count(0)
    p.keyboard.press('Home')
    expect(l('#fnsSlideShowTitle')).to_have_text(HEAD[0])
    expect(l('#fnsSlideShowText')).to_be_hidden()
    expect(l('#fnsSlideShowImage')).to_be_hidden()
    expect(frame).to_have_attribute('data-layout','title')
    expect(l('#fnsSlideShowPrev')).to_be_disabled()
    press(p,'#fnsSlideShowNext')
    expect(l('#fnsSlideShowTitle')).to_have_text(HEAD[1])
    expect(frame).to_have_attribute('data-layout','image-left')
    expect(l('#fnsSlideShowText')).to_have_text(LEFT_TEXT)
    expect(l('#fnsSlideShowImage')).to_be_visible()
    expect(l('#fnsSlideShowText').locator('tag')).to_have_count(0)
    assert l('#fnsSlideShowImage').get_attribute('src').startswith('data:image/jpeg;base64,')
    assert frame.evaluate("el=>getComputedStyle(el).getPropertyValue('--ps-show-bg').trim().toLowerCase()")==LEFT_BG
    p.keyboard.press('End')
    expect(l('#fnsSlideShowTitle')).to_have_text(HEAD[2])
    expect(frame).to_have_attribute('data-layout','image-right')
    expect(l('#fnsSlideShowNext')).to_be_disabled()
    p.keyboard.press('ArrowLeft')
    expect(l('#fnsSlideShowTitle')).to_have_text(HEAD[1])
    p.keyboard.press('ArrowRight')
    expect(l('#fnsSlideShowTitle')).to_have_text(HEAD[2])
    bounds=show.bounding_box()
    v=p.viewport_size
    assert bounds['x']>=-1 and bounds['y']>=-1 and bounds['x']+bounds['width']<=v['width']+1
    assert bounds['y']+bounds['height']<=v['height']+1,bounds
    if p.evaluate('fnsWin.platform')=='android':
        assert p.evaluate('window.__fnsBackNative()')
    else:
        p.keyboard.press('Escape')
    expect(show).to_be_hidden()
    expect(l('#fnsPresentation')).to_be_visible()
    expect(l('#fnsSlideList button[aria-current="true"]')).to_have_attribute('data-slide-index',current)
    assert p.evaluate('()=>({revision,slides:JSON.stringify(focusNote.slides),html:focusNote.html})')==before
    assert p.evaluate("document.getElementById('fnsPresentation').contains(document.activeElement)")


def isolated_viewer(browser,html,host,dims):
    p,err,blocked=mount(browser,dims,host,html,touch=host=='android')
    try:
        l=p.locator
        open_first(p)
        l('#fnsNoteEditorMode').select_option('presentation')
        l('#fnsSlideTitle').fill('Документ в редакторе')
        p.evaluate('flushDb()')
        snapshot=p.evaluate('()=>({revision,html:focusNote.html,slides:JSON.stringify(focusNote.slides)})')
        assert p.evaluate("""() => {
          const c=document.createElement('canvas');c.width=12;c.height=9;
          const ctx=c.getContext('2d');ctx.fillStyle='#ff8844';ctx.fillRect(0,0,12,9);
          const jpeg=c.toDataURL('image/jpeg');
          return fnsSlideShow.open([
            {title:'Титул',body:'В титульном макете скрыто',layout:'title'},
            {title:'Левое фото',body:['- a','- b','Строка <голос> & знак'].join(String.fromCharCode(10)),
             layout:'image-left',background:'#17395e',image:jpeg},
            {title:'Ошибка формата',body:'Не HTML',layout:'image-right',
             background:'url(https://unused.invalid/never)',image:'https://unused.invalid/image.jpg'}
          ],0,document.querySelector('#fnsSlideTitle'));
        }""")
        show=l('#fnsSlideShowDialog')
        expect(show).to_be_visible()
        assert show.evaluate('el=>el.open&&el.matches(":modal")')
        expect(show.locator('input,textarea,[contenteditable=true]')).to_have_count(0)
        expect(l('#fnsSlideShowText')).to_be_hidden()
        expect(l('#fnsSlideShowPrev')).to_be_disabled()
        expect(l('#fnsSlideShowClose')).to_be_focused()
        press(p,'#fnsSlideShowNext')
        expect(l('#fnsSlideShowTitle')).to_have_text('Левое фото')
        expect(l('#fnsSlideShowText ul li')).to_have_text(['a','b'])
        expect(l('#fnsSlideShowText p')).to_have_text('Строка <голос> & знак')
        expect(l('#fnsSlideShowImage')).to_be_visible()
        assert l('#fnsSlideShowFrame').evaluate("e=>e.style.getPropertyValue('--ps-show-bg')")=='#17395e'
        assert l('#fnsSlideShowImage').evaluate('async e=>{await e.decode();return[e.naturalWidth,e.naturalHeight]}')==[12,9]
        p.keyboard.press('End')
        assert l('#fnsSlideShowImage').get_attribute('src') is None
        expect(l('#fnsSlideShowFrame')).to_have_attribute('data-layout','text')
        expect(l('#fnsSlideShowNext')).to_be_disabled()
        p.keyboard.press('Home')
        expect(l('#fnsSlideShowTitle')).to_have_text('Титул')
        if host=='android':
            assert p.evaluate('window.__fnsBackNative()')
        else:
            p.keyboard.press('Escape')
        expect(show).to_be_hidden()
        expect(l('#fnsSlideTitle')).to_be_focused()
        assert p.evaluate('()=>({revision,html:focusNote.html,slides:JSON.stringify(focusNote.slides)})')==snapshot
        assert not err and not blocked,(err,blocked)
        print(f'PASS direct local viewer {host} {dims}: modal/focus, markdown bullets as text, local JPEG, no external photo/color or writes',flush=True)
    finally:
        p.context.close()


def trigger_export(p):
    l=p.locator
    press(p,'#fnsSlideExportPptx')
    expect(l('#fnsDocExportFormat')).to_have_value('pptx')
    press(p,'#fnsDocSave')


def check_pptx_file(path):
    from pptx import Presentation
    from read_export import check_ooxml,check_pptx
    check_ooxml(path,'ppt/presentation.xml')
    full_text,pictures=check_pptx(path)
    assert pictures==2
    assert DOC_SECRET not in full_text and 'Сценарий ролика' not in full_text and TITLE_BODY not in full_text
    assert LEFT_TEXT in full_text and RIGHT_TEXT in full_text
    deck=Presentation(path)
    assert len(deck.slides)==3
    for i,slide in enumerate(deck.slides):
        ink=[s.text for s in slide.shapes if s.has_text_frame and s.text.strip()]
        assert HEAD[i] in ink,(i,ink)
        pic=[s for s in slide.shapes if s.shape_type==13]
        if i==0:
            assert not pic
        else:
            assert len(pic)==1 and pic[0].image.content_type=='image/jpeg'
            if i==1:
                assert pic[0].left+pic[0].width//2 < deck.slide_width//2
            else:
                assert pic[0].left+pic[0].width//2 > deck.slide_width//2
            assert str(slide.background.fill.fore_color.rgb).lower()==[LEFT_BG,RIGHT_BG][i-1][1:]


def other_native_formats(p,root):
    from read_export import check_docx,check_pdf
    l=p.locator
    for fmt, inspect in [('docx',check_docx),('pdf',check_pdf)]:
        press(p,'#fnsDocNote')
        l('#fnsDocExportFormat').select_option(fmt)
        press(p,'#fnsDocSave')
        expect(l('#fnsDocSave')).to_be_enabled()
        path=Path(root)/f'export.{fmt}'
        assert path.is_file(),path
        text,pictures=inspect(path)
        assert pictures==2,(fmt,pictures)
        assert LEFT_TEXT in text and RIGHT_TEXT in text,(fmt,text)
        assert TITLE_BODY not in text and DOC_SECRET not in text
    print('PASS same two typed photos remain embedded in DOCX and PDF (no markup duplication)',flush=True)


def desktop_native(browser,html,exe,reader,keep=None):
    from cross_device import Device,open_device
    with TemporaryDirectory(prefix='fns-presentation-') as tmp:
        host=Device(exe,tmp,'windows')
        try:
            host.seed(state())
            p,errors=open_device(browser,html,host)
            try:
                slides,document=fill_and_save(p)
                found=host.snapshot()['boards'][0]['notes'][0]
                assert found['slides']==slides and found['html']==document
                p.reload()
                open_first(p)
                titles(p,HEAD)
                assert p.evaluate('focusNote.slides')==slides
                if reader:
                    view_only(p)
                trigger_export(p)
                expect(p.locator('#fnsDocSave')).to_be_enabled()
                path=Path(tmp)/'export.pptx'
                assert path.is_file(),host.events
                check_pptx_file(path)
                assert not errors,errors
                if keep:keep.write_bytes(path.read_bytes())
                other_native_formats(p,tmp)
                print('PASS native Rust workspace and reload, real editable 3-slide PowerPoint, layout/photo/background and no document leak',flush=True)
            finally:
                p.context.close()
        finally:
            host.close()


def simulated(browser,html,host,dims,reader,durable=True):
    p,err,blocked=mount(browser,dims,host,html,touch=host=='android')
    try:
        slides,document=fill_and_save(p,durable)
        if durable:
            persisted=p.evaluate('qaWorkspace.boards[0].notes[0]')
            assert persisted['slides']==slides and persisted['html']==document
        if reader:
            view_only(p)
        trigger_export(p)
        p.wait_for_function("() => qaRequests.filter(q=>q.cmd==='export').length===1")
        payload=p.evaluate("qaRequests.find(q=>q.cmd==='export').data")
        assert payload['format']=='pptx'
        out=payload['content']['notes']
        assert len(out)==3 and [s['title'] for s in out]==HEAD
        permitted={'presentation','title','html','layout','background','image'}
        assert all(s.get('presentation') is True and set(s)<=permitted for s in out),[set(s) for s in out]
        assert [s.get('layout','text') for s in out]==['title','image-left','image-right']
        assert out[1]['background']==LEFT_BG and out[2]['background']==RIGHT_BG
        assert '&lt;tag&gt; &amp;' in out[1]['html'] and out[0]['html']==''
        assert 'image' not in out[0] and slides[0]['image'] not in repr(out), 'hidden title photo leaked'
        assert all('<img' not in s['html'] for s in out), 'typed media duplicated in HTML'
        assert out[1]['image']==slides[1]['image'] and out[2]['image']==slides[2]['image']
        assert DOC_SECRET not in repr(out) and 'Сценарий ролика' not in repr(out)
        assert not err and not blocked,(err,blocked)
        print(f'PASS {host} {dims}: duplicate/reorder, independent photo controls, document separation, durable={durable}, read-only={reader}, PPTX payload',flush=True)
    finally:
        p.context.close()


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--html', type=Path, default=Path(__file__).resolve().parents[2]/'assets/index.html')
    args.add_argument('--ipc',type=Path)
    args.add_argument('--chromium',default='/tmp/chromium')
    args.add_argument('--editor-only',action='store_true',help='Only for pre-integration editor snapshots, not release QA.')
    args.add_argument('--viewer-only',action='store_true',help='Test only the independently built viewer.')
    args.add_argument('--unstored-preview',action='store_true',help='Skip portable storage checks before integration (not release QA).')
    args.add_argument('--keep-pptx',type=Path,help='Optional file target for the generated synthetic fixture.')
    args.add_argument('--native-only',action='store_true',help='Use only the full browser plus native Rust path.')
    a=args.parse_args()
    if a.native_only and not a.ipc:args.error('--native-only requires --ipc')
    html=a.html.read_text('utf-8')
    print('Renderer SHA256:',hashlib.sha256(html.encode()).hexdigest(),flush=True)
    with sync_playwright() as pw,pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu']) as browser:
        if a.viewer_only:
            for host,dims in [('windows',(561,360)),('android',(320,570)),('android',(760,355))]:
                isolated_viewer(browser,html,host,dims)
        else:
            if not a.native_only:
                for host,dims in [('windows',(1280,800)),('android',(320,570))]:
                    simulated(browser,html,host,dims,not a.editor_only, not a.unstored_preview)
            if a.ipc:
                desktop_native(browser,html,a.ipc,not a.editor_only,a.keep_pptx)
