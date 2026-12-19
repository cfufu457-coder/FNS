"""Chromium regression for canvas-node chrome at extreme board zoom.

Run: CHROMIUM=/usr/bin/chromium python3 tests/ui/canvas_modules_zoom.py
Real host JS/CSS and browser layout; A generic trusted editor/IPC are fixtures. The board grid is
checked separately in the full renderer (optional first argument: index.html).
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ASSETS = Path(__file__).resolve().parents[2] / "assets"
PAGE = """<style>
body{margin:0} #wrap{position:relative;width:960px;height:560px;overflow:hidden}
#board{position:absolute;inset:0}
</style><main id="wrap"><div id="board"></div></main>"""
FIXTURE = """async () => {
    const mk = (id, x) => ({id,kind:'test_editor',pos:{x,y:80},size:{x:420,y:300},mode:'Normal'});
    const modules = [mk('first',0),mk('second',470)];
    const ports = [{key:'image_out',label:'Выход PNG',direction:'Output'},{key:'image_in',label:'Вход PNG',direction:'Input'}];
    const views = modules.map(({id})=>({id,title:'Очень длинное название тестового модуля',ports,view:{component:'test_editor',props:{}}}));
    const moduleLinks = [{from:{module_id:'first',port_key:'image_out'},to:{module_id:'second',port_key:'image_in'}}];
    window.FnsBuiltinViews=new Map([['test_editor',root=>{
        const tool=document.createElement('button');tool.type='button';tool.textContent='Кисть';root.append(tool);
        const canvas=document.createElement('canvas');canvas.width=800;canvas.height=600;root.append(canvas);
        return {sync(){},surface:canvas};
    }]]);
    window.zoomQA={pan:{x:90,y:100},zoom:1};
    window.callsQA=[];
    window.canvasQA=window.FnsCanvasModules.mount({
        wrap:document.querySelector('#wrap'),board:document.querySelector('#board'),
        getBoardId:()=> 'board',getCamera:()=>window.zoomQA,
        onError:e=>{throw e},
        invoke:(_,msg)=>{
            window.callsQA.push(msg);
            if(msg.op==='action'){
                const module=modules.find(m=>m.id===msg.id);
                if(msg.action==='maximize') module.mode=module.mode==='Maximized'?'Normal':'Maximized';
            }
            return Promise.resolve({boardId:'board',modules,views,moduleLinks});
        }
    });
    await window.canvasQA.refresh();
}"""
GEOMETRY = """el => {
    const {x,y,width,height}=el.getBoundingClientRect();
    const outside=[[x+width+1,y+1],[x+1,y+height+1],[x+width+10,y+17]];
    return {
        x,y,width,height,
        offenders:[...el.querySelectorAll('button,canvas,[data-edge],.fns-canvas-titlebar,.fns-canvas-ports')]
          .filter(child => {
            const rect=child.getBoundingClientRect();
            const style=getComputedStyle(child);
            return rect.width>0 && rect.height>0 && style.visibility!=='hidden' &&
              (rect.right>x+width+0.5 || rect.bottom>y+height+0.5 || rect.left<x-0.5);
          }).map(child=>child.className||child.textContent),
        hitOutside:outside.some(([cx,cy])=>el.contains(document.elementFromPoint(cx,cy)))
    };
}"""


def set_zoom(page, value):
    page.evaluate("value=>{zoomQA.zoom=value;canvasQA.layout()}", value)


def close_enough(actual, expected):
    return abs(actual - expected) < 0.1


def exercise(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_content(PAGE)
    page.add_style_tag(path=ASSETS / "canvas_modules.css")
    page.add_script_tag(path=ASSETS / "canvas_modules.js")
    page.evaluate(FIXTURE)
    first = page.locator('[data-module-id="first"]')
    close = first.get_by_role("button", name="Удалить с доски")
    output = first.locator('[data-port-key="image_out"]')
    tool = first.get_by_role("button", name="Кисть")
    line = page.locator(".fns-canvas-links path")
    for item in (close, output, tool):
        expect(item).to_be_visible()
    expect(line).to_have_count(1)

    # With a 1% zoom, the 420x300 world rectangle is still 4.2x3 px.
    # A full-size chrome or resizer must not overlap empty board space.
    set_zoom(page, 0.01)
    tiny = first.evaluate(GEOMETRY)
    assert all(close_enough(tiny[key], value) for key,value in
               dict(x=90,y=100.8,width=4.2,height=3).items()), tiny
    assert not tiny["offenders"] and not tiny["hitOutside"], tiny
    for item in (close, output, tool):
        expect(item).to_be_hidden()
    expect(line).to_have_count(1)
    endpoint = line.get_attribute("d").split("C")[0].removeprefix("M").split()
    assert abs(float(endpoint[0]) - (tiny["x"]+tiny["width"])) < 0.1, endpoint
    assert abs(float(endpoint[1]) - (tiny["y"]+tiny["height"]/2)) < 0.1, endpoint

    # Modifying the camera is visual only, does not remove a node or link.
    page.mouse.click(tiny["x"]+tiny["width"]/2,tiny["y"]+tiny["height"]/2)
    expect(first).to_have_attribute("data-selected", "true")
    set_zoom(page, 1)
    assert close_enough(first.bounding_box()["width"], 420)
    for item in (close, output, tool):
        expect(item).to_be_visible()
    expect(line).to_have_count(1)
    assert page.evaluate("callsQA.map(c=>c.op)") == ["open"]
    set_zoom(page, 0.01)
    page.mouse.dblclick(tiny["x"]+tiny["width"]/2,tiny["y"]+tiny["height"]/2)
    expect(first).to_have_attribute("data-mode", "Maximized")
    for item in (close, output, tool):
        expect(item).to_be_visible()
    assert page.evaluate("callsQA.at(-1).action") == "maximize"
    assert not errors, errors


def board_grid(page, source):
    app="https://localhost/index.html"
    page.route("**/*", lambda route: route.fulfill(content_type="text/html; charset=utf-8", body=source)
               if route.request.url==app else route.abort())
    page.goto(app)
    page.wait_for_function("() => started")
    initial=page.evaluate("""() => {
        enterBoard({id:'grid-test',name:'Grid',notes:[],links:[]});
        centerOn(10000,10000,1);
        return getComputedStyle(board).backgroundImage;
    }""")
    assert initial!="none",initial
    result=page.evaluate("""() => {
        setZoomAt(.01,wrap.clientWidth/2,wrap.clientHeight/2);
        return {
            zoom,
            width:board.getBoundingClientRect().width,
            suppressed:board.classList.contains('fns-board-grid-suppressed'),
            background:getComputedStyle(board).backgroundImage
        };
    }""")
    # At this zoom, the 20,000-world-unit patterned layer collapses into
    # a visible gray block unless the pattern alone is suppressed.
    assert result=={"zoom":.01,"width":200,"suppressed":True,"background":"none"},result
    restored=page.evaluate("""() => {
        setZoomAt(1,wrap.clientWidth/2,wrap.clientHeight/2);
        return getComputedStyle(board).backgroundImage;
    }""")
    assert restored==initial,(restored,initial)


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
            exercise(browser.new_page(viewport={"width":960,"height":560}))
            path=Path(sys.argv[1]) if len(sys.argv)>1 else ASSETS/"index.html"
            board_grid(browser.new_page(viewport={"width":960,"height":560}),path.read_text("utf-8"))
    print("PASS: module chrome and hitboxes at 1% zoom, intact links, restored controls and maximize; no transformed gray grid at 1%")
