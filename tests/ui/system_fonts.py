"""Offline exact renderer: Windows installed family names and note overrides.

The host IPC and its font list are fixtures; no Windows GUI claim is made.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from studio import APP, state


def run(html_path):
    html = html_path.read_text('utf-8')
    fixture = state()
    fixture['settings']['fontChoice'] = 'note-sans'
    init = r"""kind => {
      window.qaWorkspace=SNAPSHOT;
      window.qaFonts=['DejaVu Serif','dejavu serif','Segoe UI','Дежавю Плюс','@Vertical','A/B','  '];
      window.qaRequests=[];
      const endpoint={postMessage(raw){
        const packet=JSON.parse(raw), {id,cmd,data}=packet;
        window.qaRequests.push(packet);
        let answer=null;
        if(cmd==='load')answer=window.qaWorkspace;
        if(cmd==='save')window.qaWorkspace=data;
        if(cmd==='listSystemFonts')answer=window.qaFonts;
        if(cmd==='syncReminders')answer={available:false,exact:false};
        setTimeout(()=>window.__fnsReply(id,true,answer),0);
      }};
      if(kind==='android')window.__fnsAndroid=endpoint;
      else {window.chrome||={};window.chrome.webview=endpoint;}
    }""".replace('SNAPSHOT', json.dumps(fixture, ensure_ascii=False))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv('CHROMIUM'))
        for kind in ('windows', 'android'):
            page = browser.new_page(viewport={'width': 1230, 'height': 820}, reduced_motion='reduce')
            errors, unexpected = [], []
            page.on('pageerror', lambda e: errors.append(str(e)))
            def route(request):
                if request.request.url == APP:
                    request.fulfill(status=200, content_type='text/html; charset=utf-8', body=html)
                else:
                    unexpected.append(request.request.url)
                    request.abort()
            page.route('**/*', route)
            page.add_init_script('(' + init + ')(' + json.dumps(kind) + ')')
            page.goto(APP)
            page.wait_for_function('()=>started')
            page.evaluate("fnsNavigator.open('settings')")
            chooser = page.locator('#fontChoice')
            expect(chooser).to_be_visible()
            if kind == 'android':
                assert page.evaluate('fnsWin.listSystemFonts()') == []
                expect(chooser.locator('optgroup')).to_have_count(0)
                assert not page.evaluate("qaRequests.some(x=>x.cmd==='listSystemFonts')")
                assert not errors and not unexpected, (errors, unexpected)
                page.close()
                continue
            names = chooser.locator('optgroup option')
            expect(names).to_have_count(3)
            assert names.all_text_contents() == ['DejaVu Serif', 'Segoe UI', 'Дежавю Плюс']
            initial_packets = page.evaluate("qaRequests.filter(x=>x.cmd==='listSystemFonts')")
            assert len(initial_packets) == 1 and set(initial_packets[0]) == {'cmd', 'id'}
            chooser.select_option('system:DejaVu Serif')
            assert page.evaluate('fnsFont.initial()') == {
                'fontStyle': {'preset': 'note-sans', 'system': 'DejaVu Serif'}}
            assert page.evaluate('db.boards.flatMap(b=>b.notes.map(n=>n.fontStyle))') == [
                {'preset':'note-sans'}] * 3
            assert 'systemNoteFont' not in page.evaluate('portableSettings(db.settings)')
            page.evaluate("fnsNavigator.open('boards');enterBoard(db.boards[0]);openNoteFocus(state.notes[0],true)")
            paper = page.locator('#atlasPaperToggle')
            paper.press('Enter')
            note_picker = page.locator('#fnsNoteFont')
            expect(note_picker).to_be_visible()
            expect(note_picker).to_have_value('note-sans')
            note_picker.select_option('system:DejaVu Serif')
            editor = page.locator('#nfEditor')
            assert 'DejaVu Serif' in editor.evaluate('e=>getComputedStyle(e).fontFamily')
            assert 'DejaVu Serif' not in page.locator('#nfTop').evaluate('e=>getComputedStyle(e).fontFamily')
            page.evaluate('flushDb()')
            note = page.evaluate('qaWorkspace.boards[0].notes[0]')
            assert note['fontStyle'] == {'preset': 'note-sans', 'system': 'DejaVu Serif'}
            assert 'font-family' not in note['html']
            assert page.evaluate('qaWorkspace.boards[0].notes[1].fontStyle') == {'preset':'note-sans'}
            # Updated installed catalog: fallback keeps the portable name and
            # note CSS doesn’t apply a name that this device did not enumerate.
            page.evaluate("qaFonts=['Segoe UI'];__fnsEvent('fontsChanged')")
            expect(note_picker.locator('option[value="system:DejaVu Serif"][disabled]')).to_have_count(1)
            assert 'DejaVu Serif' not in editor.evaluate('e=>getComputedStyle(e).fontFamily')
            assert page.evaluate('focusNote.fontStyle.system') == 'DejaVu Serif'
            page.evaluate("qaFonts=['DejaVu Serif'];__fnsEvent('fontsChanged')")
            expect(note_picker.locator('option[value="system:DejaVu Serif"]:not([disabled])')).to_have_count(1)
            assert 'DejaVu Serif' in editor.evaluate('e=>getComputedStyle(e).fontFamily')
            page.evaluate("fnsNavigator.open('notes')")
            first = page.locator('.fns-note-preview[data-note-id=n1] .fns-preview-copy')
            second = page.locator('.fns-note-preview[data-note-id=n2] .fns-preview-copy')
            assert 'DejaVu Serif' in first.evaluate('e=>getComputedStyle(e).fontFamily')
            assert 'DejaVu Serif' not in second.evaluate('e=>getComputedStyle(e).fontFamily')
            assert not errors and not unexpected, (errors, unexpected)
            page.close()
        browser.close()
    print('ok: installed family opt-in, per-note selection, old-note freeze, missing-font fallback, portable names only, Android no enumeration, offline')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('html', type=Path)
    run(cli.parse_args().html)
