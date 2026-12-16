"""Offline ABR checks through the file chooser, board ink and FNS transfer.

The tiny sample masks are hand-authored here. The section, length, alignment
and mask layout follow GNOME GIMP's independent ABR reader (no copied brushes):
https://github.com/GNOME/gimp/blob/master/app/core/gimpbrush-load.c

CHROMIUM=/path/to/chromium python3 tests/ui/abr_import.py [assets/index.html]
Native transport is mocked. No physical stylus/OS dialog or real workspace.
"""
import base64
import os
from pathlib import Path
import struct
import sys

from playwright.sync_api import expect, sync_playwright
from studio import mount, tap


N = 16
INK = '#fe21b6'
RAW = bytes(255 if 3 <= x <= 12 and 2 <= y <= 6 else 0 for y in range(N) for x in range(N))
RLE = bytes(255 if 3 <= x <= 12 and 9 <= y <= 13 else 0 for y in range(N) for x in range(N))


def make_abr(version, revision, samples):
    def entry(i, mask, packbits):
        data = bytes([36]) + f'4e628c74-902a-4990-b147-{i:012x}'.encode('ascii')
        data += bytes({1: 10, 2: 264}[revision])
        data += struct.pack('>iiiiHB', -7, -5, N - 7, N - 5, 8, packbits)
        if packbits:
            # Both literal and repeated runs in row-specific streams. Cover
            # a real run at the start of fully transparent rows as well.
            rows = []
            for k in range(0, len(mask), N):
                row = mask[k:k + N]
                if any(row):
                    rows.append(bytes([2]) + row[:3] + bytes([247, 255, 254, 0]))
                else:
                    rows.append(bytes([241, 0]))
            data += b''.join(struct.pack('>H', len(row)) for row in rows) + b''.join(rows)
        else:
            data += mask
        return struct.pack('>I', len(data)) + data + bytes(-len(data) % 4)

    records = b''.join(entry(i, *sample) for i, sample in enumerate(samples, 1))
    section = lambda kind, data: b'8BIM' + kind + struct.pack('>I', len(data)) + data + bytes(-len(data) % 4)
    return struct.pack('>HH', version, revision) + section(b'samp', records)


def pick(page, filename, data):
    with page.expect_file_chooser() as picker:
        tap(page, '#fnsSketchBrushImport')
    picker.value.set_files({'name': filename, 'mimeType': 'application/x-photoshop-abr', 'buffer': data})


def ink_pixels(page, point):
    # Count the actual tinted pixels in the screenshot, not DOM image URLs.
    # Data-only PNG decode keeps this test independent of a Python image library.
    x, y = point
    capture = page.screenshot(clip={'x':x - 12, 'y':y - 13, 'width':24, 'height':26}, animations='disabled')
    return page.evaluate("""async png => {
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const a=ctx.getImageData(0,0,c.width,c.height).data,tally=[0,0];
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const i=(y*c.width+x)*4;
        if(Math.abs(a[i]-254)<5&&Math.abs(a[i+1]-33)<5&&Math.abs(a[i+2]-182)<5)
          tally[y<c.height/2?0:1]++;
      }
      return tally;
    }""", base64.b64encode(capture).decode())


def verify_mask(page, expected):
    stamp=page.evaluate('fnsSketch.currentStamp()')
    assert stamp == {'w':N, 'h':N, 'a':base64.b64encode(expected).decode()}, stamp


def note_stamp(page, host):
    v=page.locator
    page.evaluate('openNoteFocus(state.notes[0],true)')
    if host=='android':
        tap(page,'#nfDock [data-group=insert]')
    else:
        expect(v('#nfEditor')).to_be_focused()
        tap(page,'#nfMoreTools')
    tap(page,'#nfTools [data-fns-icon=edit]')
    expect(v('#fnsNoteDrawStamp')).to_be_checked()
    canvas=v('#fnsNoteDrawCanvas')
    r=canvas.bounding_box()
    center=(r['x']+r['width']/2,r['y']+r['height']/2)
    if host=='android':
        page.touchscreen.tap(*center)
    else:
        page.mouse.click(*center)
    alpha=canvas.evaluate('(c)=>[192,208].map(y=>c.getContext("2d").getImageData(320,y,1,1).data[3])')
    assert alpha==[0,255],alpha
    tap(page,'#fnsNoteDrawInsert')
    picture=v('#nfEditor figure img')
    expect(picture).to_have_count(1)
    assert picture.get_attribute('src').startswith('data:image/png;base64,')
    tap(page,'#nfBack')
    expect(v('#noteFocus')).to_be_hidden()


def run(browser, html, host, dims):
    page, errors, blocked=mount(browser,dims,host,html)
    v=page.locator
    is_mobile=host=='android'
    hit=lambda p:(page.touchscreen.tap if is_mobile else page.mouse.click)(*p)
    try:
        (v('.bopen').first.tap if is_mobile else v('.bopen').first.click)()
        expect(v('#wrap')).to_be_visible()
        tap(page,'[data-sketch=tool]')
        tap(page,'[data-sketch=brush]')
        pane=v('#fnsSketchBrushSettings')
        tips=v('#fnsSketchAbrTips .sketch-abr-tip')
        expect(pane).to_be_visible()
        expect(v('#fnsSketchBrushName, #fnsSketchBrushExport')).to_have_count(0)
        assert '.abr' in v('#fnsSketchBrushFile').get_attribute('accept')
        pick(page, 'Raw test.abr', make_abr(6,1,[(RAW,False)]))
        expect(tips).to_have_count(1)
        (tips.first.tap if is_mobile else tips.first.click)()
        expect(tips.first).to_have_attribute('aria-pressed','true')
        verify_mask(page,RAW)
        v('#fnsSketchColor').fill(INK)
        v('#fnsSketchOpacity').press('End')
        v('#fnsSketchWidth').press('End')
        tap(page,'[data-sketch=brush]')
        expect(v('[data-sketch=pen]')).to_have_attribute('aria-pressed','true')
        # Board ink sits below note cards. Select two empty areas so an
        # opaque note or mobile toolbar cannot hide the sampled stamp.
        points=page.evaluate("""() => {
          const box=wrap.getBoundingClientRect(),points=[];
          for(const y of [.44,.56,.67,.77,.83])for(const x of [.23,.76,.53,.38,.64]){
            const p=[Math.round(box.x+x*box.width),Math.round(box.y+y*box.height)];
            if(points.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<70))continue;
            const free=[-16,0,16].every(dx=>[-16,0,16].every(dy=>{
              const hit=document.elementFromPoint(p[0]+dx,p[1]+dy);
              return hit&&wrap.contains(hit)&&!hit.closest('.note,button,input,#fnsSketchTools,aside');
            }));
            if(free)points.push(p);
          }
          return points;
        }""")
        assert len(points)>=2,points
        p1,p2=points[:2]
        assert ink_pixels(page,p1)==[0,0] and ink_pixels(page,p2)==[0,0]
        hit(p1)
        page.wait_for_function('fnsSketch.current().length===1')
        before=page.evaluate('fnsSketch.current()[0]')
        assert before['type']=='pen' and before['stamp']['a']==base64.b64encode(RAW).decode(), before
        top,bottom=ink_pixels(page,p1)
        assert top>12 and bottom==0,(p1,top,bottom)

        tap(page,'[data-sketch=layers]')
        tap(page,'#fnsSketchLayerAdd')
        v('#fnsSketchLayerName').fill('Оттиски')
        v('#fnsSketchLayerName').press('Tab')
        expect(v('#fnsSketchLayerSelect')).to_have_value('1')
        tap(page,'[data-sketch=brush]')
        pick(page, 'PackBits test.abr', make_abr(10,2,[(RAW,False),(RLE,True)]))
        expect(tips).to_have_count(2)
        (tips.last.tap if is_mobile else tips.last.click)()
        expect(tips.last).to_have_attribute('aria-pressed','true')
        expect(tips.first).to_have_attribute('aria-pressed','false')
        verify_mask(page,RLE)
        # A damaged sample does not overwrite the valid, selected tip.
        pick(page, 'Truncated.abr', make_abr(10,2,[(RAW,False)])[:-8])
        expect(v('.sketch-status')).to_contain_text('Нужен поддерживаемый')
        expect(tips).to_have_count(2)
        verify_mask(page,RLE)
        v('#fnsSketchWidth').press('End')
        v('#fnsSketchOpacity').press('End')
        tap(page,'[data-sketch=brush]')
        hit(p2)
        page.wait_for_function('fnsSketch.current().length===2')
        after=page.evaluate('fnsSketch.current()[1]')
        assert after['type']=='pen' and after['layer']==1 and after['stamp']['a']==base64.b64encode(RLE).decode(),after
        top,bottom=ink_pixels(page,p2)
        assert top==0 and bottom>12,(p2,top,bottom)

        tap(page,'[data-sketch=layers]')
        tap(page,'#fnsSketchLayerVisibility')
        tap(page,'[data-sketch=layers]')
        assert ink_pixels(page,p2)==[0,0] and ink_pixels(page,p1)[0]>12
        tap(page,'[data-sketch=layers]')
        tap(page,'#fnsSketchLayerVisibility')
        tap(page,'[data-sketch=layers]')
        assert ink_pixels(page,p2)[1]>12
        tap(page,'[data-sketch=erase]')
        hit(p2)
        assert page.evaluate('fnsSketch.current()')==[before]
        tap(page,'[data-sketch=undo]')
        assert page.evaluate('fnsSketch.current()')==[before,after]
        assert ink_pixels(page,p2)[1]>12

        note_stamp(page,host)
        page.evaluate('flushDb()')
        assert 'data:image/png;base64,' in page.evaluate('qaWorkspace.boards[0].notes[0].html')
        assert page.evaluate('qaWorkspace.boards[0].sketch')==[before,after]
        assert page.evaluate('qaWorkspace.boards[0].sketchLayers[1].name')=='Оттиски'
        page.evaluate('exportBoard()')
        page.evaluate('exportWorkspace()')
        page.wait_for_function("qaRequests.filter(x=>x.cmd==='export').length===2")
        transferred=page.evaluate("""() => qaRequests.filter(x=>x.cmd==='export').map(x=>{
          const original=x.data.content;
          const copy=browserBoards(JSON.parse(JSON.stringify(original)),transferVersion(original));
          return {version:original.version,sketch:copy.boards[0].sketch,layers:copy.boards[0].sketchLayers};
        })""")
        assert [x['version'] for x in transferred]==[3,4],transferred
        assert all(x['sketch']==[before,after] and x['layers'][1]['name']=='Оттиски' for x in transferred)
        page.evaluate('enterBoard(db.boards[1]);enterBoard(db.boards[0])')
        assert page.evaluate('fnsSketch.current()')==[before,after]
        # A board can recenter on reopen. Inspect both freshly rendered SVG
        # image sources in local pixel space, independently of camera/zoom.
        restored=v('#fnsSketchLayer image.sketch-abr-stroke')
        expect(restored).to_have_count(2)
        ink=restored.evaluate_all("""async nodes => Promise.all(nodes.map(async n=>{
          const img=new Image();img.src=n.getAttribute('href');await img.decode();
          const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
          const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
          const a=ctx.getImageData(0,0,c.width,c.height).data,t=[0,0];
          for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)
            if(a[(y*c.width+x)*4+3]>200)t[y<c.height/2?0:1]++;
          return t;
        }))""")
        assert ink[0][0]>12 and ink[0][1]==0 and ink[1][0]==0 and ink[1][1]>12,ink
        assert not errors and not blocked,(errors,blocked)
        print(f'PASS {host} {dims}: ABR v6 raw and v10 PackBits, stencil pixels, layers, erase/undo, save, reopen and both transfers')
    finally:
        page.context.close()


if __name__=='__main__':
    path=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/'assets/index.html'
    html=path.read_text(encoding='utf-8')
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-gpu']) as browser:
            run(browser,html,'windows',(1280,800))
            run(browser,html,'android',(390,844))
