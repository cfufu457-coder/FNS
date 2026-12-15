"""Offline DOM/asset regression: python3 tests/renderer_content.py (Playwright + Chromium)."""
import base64
import hashlib
import os
from pathlib import Path
import re
import shutil
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
css = (root / "assets/fonts.css").read_text(encoding="utf-8")
source = (root / "assets/sanitize.js").read_text(encoding="utf-8")
expected = (root / "licenses/Font-sources.txt").read_text(encoding="utf-8")
for family in ('Caveat', 'Montserrat'):
    assert (root / 'licenses' / (family + '-OFL.txt')).read_text(encoding='utf-8') in css
urls = re.findall(r'url\(([^)]+)\)', css)
assert len(urls) == 9
for url in urls:
    assert url.startswith("data:font/woff2;base64,")
    font = base64.b64decode(url.split(',', 1)[1], validate=True)
    assert font[:4] == b"wOF2"
    assert hashlib.sha256(font).hexdigest() in expected

with sync_playwright() as pw:
    executable = os.environ.get("CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
    browser = pw.chromium.launch(executable_path=executable)
    try:
        page = browser.new_page()
        page.context.set_offline(True)
        requests = []
        page.on("request", lambda r: requests.append(r.url))
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_content('<meta charset="utf-8"><style>' + css + '</style><body></body>')
        page.add_script_tag(content=source)
        metrics = page.evaluate(r"""
        async () => {
          const clean = window.fnsClean;
          let assertions = 0;
          function check(cond, name) {
            if (!cond) throw new Error(name);
            ++assertions;
          }
          function reject(fn, name) {
            let failed = false;
            try { fn(); } catch { failed = true; }
            check(failed, name);
          }
          const img = document.createElement('canvas');
          img.width = img.height = 10;
          const c = img.getContext('2d');
          c.fillStyle = '#7c3aed'; c.fillRect(1,1,7,5);
          for (const type of ['jpeg', 'png', 'webp']) {
            const uri = img.toDataURL('image/' + type);
            check(clean.image(uri) === uri, type + ' image');
          }
          const uri = img.toDataURL('image/jpeg');
          check(!clean.image('data:text/plain;base64,QQ=='), 'non-image data');
          check(!clean.image('data:image/jpeg;base64,QUJDREVGR0hJSktM'), 'wrong MIME');
          check(!clean.image('https://example.invalid/photo'), 'external resource');
          const html = '<h1>Дело №1</h1><p><b>Кто?</b> <font color="#ff7412" size="5">Аня</font></p>'
            + '<div class="todo-line done"><span class="todo-chk" contenteditable="false">☑</span>&nbsp;Проверить</div>'
            + '<ol><li style="text-align: right">Место</li></ol><div class="mood" contenteditable="false">🫶</div>'
            + '<figure class="doc-img align-right" data-id="pic1" style="width: 240px; margin-right: 20px">'
            + '<div class="img-drag">Тяните</div><img src="' + uri + '"><div class="img-bar">'
            + '<button type="button" data-act="center" title="По центру">⬛</button></div></figure>'
            + '<p><br></p><blockquote style="background-color:#fbbf24">Улика</blockquote>';
          const box = document.createElement('template');
          box.innerHTML = clean.html(html);
          const get = selector => box.content.querySelector(selector);
          check(get('h1').textContent === 'Дело №1', 'unicode');
          check(get('p b').textContent === 'Кто?' && get('font').getAttribute('size') === '5', 'rich text');
          check(get('.todo-line.done .todo-chk').contentEditable === 'false', 'checkbox');
          check(get('li').style.textAlign === 'right', 'alignment');
          check(get('.mood').textContent === '🫶', 'mood');
          check(get('figure').style.width === '240px' && get('figure').style.marginRight === '20px', 'placement');
          check(get('figure.align-right img').getAttribute('src') === uri, 'photo retained');
          check(get('.img-bar button').dataset.act === 'center', 'image controls');
          check(get('figure + p br'), 'editable paragraph after photo');
          check(get('blockquote').style.backgroundColor, 'highlight');
          check(clean.html(box.innerHTML) === box.innerHTML, 'stable reopen');
          const external = clean.html('<p title="title" id="old" style="position:fixed">One</p>'
            + '<a href="https://example.invalid/">Two</a><img src="https://example.invalid/photo">');
          check(external === '<p>One</p>Two', 'discard external references and page layout');
          const note = {id:'one',html,flag:'#a855f7',tpl:'rose',paperLines:false,rot:1.75,
            marks:[{id:'p1',fx:.4,fy:.25,c:'#aabbcc'},{id:'p2',fx:.83,fy:.7,c:'#abcdef'}],
            markLinks:[['p1','p2']]};
          const board = {id:'b1',name:'Test',notes:[note,{id:'two',text:'a < b\nc',img:uri}],links:[['one','two']]};
          const db = {boards:[board,{id:'b2',name:'План',notes:[],links:[]}],boardLinks:[['b1','b2']],
            settings:{lang:'be',bgOpacity:10,cutsceneOn:false,appOpacity:0},theme:{b1:'#112233',thread:'#8899aa'}};
          const output = clean.db(db);
          const [first, second] = output.boards[0].notes;
          check(first.text.includes('Дело') && !first.text.includes('Тяните'), 'plain preview');
          check(first.text.startsWith('Дело №1\nКто?'), 'preview lines survive restart');
          check(clean.db(output).boards[0].notes[1].text === second.text, 'stable legacy preview');
          check(first.flag === '#a855f7' && first.tpl === 'rose' && first.paperLines === false, 'note style');
          check(first.markLinks[0][1] === 'p2' && output.boards[0].links[0][1] === 'two'
             && output.boardLinks[0][1] === 'b2', 'all graph levels');
          check(second.html === 'a &lt; b<br>c' && second.imgs[0].src === uri, 'legacy body and photos');
          check(output.settings.appOpacity === 0 && output.settings.lang === 'be' && !output.settings.cutsceneOn, 'settings');
          check(output.theme.thread === db.theme.thread, 'thread theme');
          reject(() => clean.board({notes:[note,note]}), 'duplicate IDs');
          reject(() => clean.board({notes:[note],links:[['one','missing']]}), 'missing link');
          reject(() => clean.board({...board,links:[['one','two'],['two','one']]}), 'duplicate links');
          reject(() => clean.board({notes:[{id:'one', x:Infinity}]}), 'invalid geometry');
          reject(() => clean.db({...db,boards:[null]}), 'missing board');
          reject(() => clean.db({...db,boardLinks:[['b1','b1']]}), 'self loops');
          reject(() => clean.db({...db,boards:Array(4097).fill(board)}), 'workspace cap');
          for (const font of document.fonts) {
            await font.load();
            check(font.status === 'loaded', 'offline font ' + font.family);
          }
          const count = 500;
          const sample = Array.from({length:count}, (_, i) =>
            ({id:'n' + i, html:'<p>Заметка</p><p><b>Улика ' + i + '</b></p>'}));
          const t = performance.now();
          const stress = clean.board({notes:sample, links:sample.slice(1).map((v,i)=>[sample[i].id,v.id])});
          const elapsedMs = Math.round(performance.now()-t);
          check(stress.notes[count-1].text.includes('499'), 'batch restore');
          return {assertions, loadedFonts:document.fonts.size, sampleNotes:count, elapsedMs};
        }
        """)
        assert not requests, requests
        assert not errors, errors
        print("PASS", metrics)
    finally:
        browser.close()
