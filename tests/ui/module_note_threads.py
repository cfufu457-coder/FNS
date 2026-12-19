"""Structural note/module graph in the real renderer, with a native catalog fixture.
Run CHROMIUM=... python3 tests/ui/module_note_threads.py
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from studio import mount
SOURCE=(Path(__file__).resolve().parents[2]/'assets/index.html').read_text('utf-8')

def scenario(browser,host):
    p,errors,blocked=mount(browser,(1280,800),host,SOURCE)
    p.evaluate("""async() => {
      const transport=window.chrome?.webview||window.webkit.messageHandlers.fns, old=transport.postMessage;
      window.FnsBuiltinViews=new Map([['test_module',(node)=>({sync(){node.textContent='Module content'}})]]);
      const rec={id:'module1',pos:{x:8240,y:7930},size:{x:360,y:230},mode:'Normal',kind:'test_module',version:1,state:{}};
      const boards=new Map();
      transport.postMessage=raw=>{
        const {id,cmd,data}=JSON.parse(raw);
        if(cmd!=='canvas')return old.call(transport,raw);
        let modules=boards.get(data.boardId)||[];
        if(data.op==='open'){modules=data.modules||[];boards.set(data.boardId,modules);}
        if(data.op==='action'&&data.action==='close'){modules=modules.filter(m=>m.id!==data.id);boards.set(data.boardId,modules);}
        const views=modules.map(m=>({id:m.id,presentation:'overlay',title:'Test module',ports:[],view:{component:m.kind,props:{}}}));
        queueMicrotask(()=>window.__fnsReply(id,true,{boardId:data.boardId,modules,views,moduleLinks:[],kinds:[],assets:{}}));
      };
      db.boards[0].modules=[rec];enterBoard(db.boards[0]);await canvasModulesController.flush();centerOn(8160,8060,.85);
    }""")
    b=p.locator('#link')
    card=p.locator('[data-module-id="module1"]')
    thumb=card.locator('.fns-app-thumbnail')
    note=p.locator('.note[data-id="n1"]')
    edges=p.locator('#lines line')
    # Note first, then app thumbnail: draw, do not open its editor.
    expect(b).to_be_visible();b.click()
    note.click(position={'x':52,'y':70});thumb.click()
    expect(edges).to_have_count(2)
    assert p.evaluate("!document.querySelector('.fns-app-dialog').open && !focusNote && referenceBoard().referenceLinks.length===1 && !referenceBoard().moduleLinks?.length")
    # Same pair in reverse order unlinks; module + other note works too.
    thumb.click()
    expect(card).to_have_class(__import__('re').compile('fns-thread-source'))
    note.click(position={'x':52,'y':70});expect(edges).to_have_count(1)
    thumb.click();p.keyboard.press('Escape')
    assert p.evaluate("!linkFrom && !document.querySelector('.fns-thread-source')")
    thumb.click();note.click(position={'x':52,'y':70});expect(edges).to_have_count(2)
    assert p.evaluate("""() => {
      const snap=makeWorkspace(), clean=fnsClean.board(snap.boards[0]);
      return snap.version===7 && clean.referenceLinks.length===1 && !clean.moduleLinks.length;
    }""")
    # Reopen board, zoom, then right-click the structural thread to remove.
    p.evaluate("async()=>{enterBoard(db.boards[1]);await canvasModulesController.flush();enterBoard(db.boards[0]);await canvasModulesController.flush();centerOn(8160,8060,.65)}")
    expect(edges).to_have_count(2)
    mid=edges.last.evaluate("""line=>{const r=line.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}""")
    p.mouse.click(*mid,button='right')
    expect(edges).to_have_count(1)
    assert not p.evaluate("!!referenceBoard().referenceLinks")
    # Normal app activation is untouched when binding mode is off.
    thumb.click();expect(p.locator('.fns-app-dialog')).to_be_visible()
    p.keyboard.press('Escape');expect(p.locator('.fns-app-dialog')).not_to_be_visible()
    # Removing a module prunes references, without disturbing ordinary note links.
    b.click();thumb.click();note.click(position={'x':52,'y':70});expect(edges).to_have_count(2)
    p.evaluate("""async()=>{const boardId=state.id;
      const response=await fnsWin.canvas({boardId,op:'action',id:'module1',action:'close'});
      canvasModulesController.render(response);await commitCanvasBoard(response);drawLinks()}""")
    expect(edges).to_have_count(1)
    assert p.evaluate("!referenceBoard().referenceLinks && state.links.length===1")
    assert not errors, errors
    assert not blocked, blocked
    p.context.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
            for host in ('windows','linux'):scenario(browser,host)
    print('PASS: structural module/note links, both orders, cancel, reload, zoom, unlink and deletion; Windows and Linux WebView bridge shapes')
