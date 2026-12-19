"""Real Chromium regression: host-level app previews, internal editor dialog, and camera isolation.

Usage: CHROMIUM=/path/to/chrome python3 tests/ui/fls_thumbnail_modal.py [index.html]
Uses the bundled FNS renderer and real browser input. FLS and an unrelated
future editor have mock native UI views and Rust API replies. No private FLS
repository is required to run this test.
"""
import base64
import copy
import hashlib
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

from smoke import APP

ART = [base64.b64decode(value) for value in [
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGPg0rj0nxLMMGrAqAGjBgwXAwCUvAMf/ZGhTQAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGPYp8H1nxLMMGrAqAGjBgwXAwBkc+8QXinyEAAAAABJRU5ErkJggg==",
]]
CAPTION = "Текст будущего модуля <эскиз>"
KINDS = {"fls_editor":"FLS", "future_editor":"Будущий редактор"}
BOARD = "test"
PORTS = [
    {"key":"image_out","label":"Выход PNG","direction":"Output","payload":"RasterPng"},
    {"key":"image_in","label":"Вход PNG","direction":"Input","payload":"RasterPng"},
]
SEED = {"boards":[{"id":BOARD,"name":"FLS preview","notes":[],"links":[],"x":20,"y":40}],
        "boardLinks":[],"settings":{"lang":"ru","transition":False,"cutsceneOn":False,"cfufixEnabled":False}}
INIT = """(() => {
    const endpoint={postMessage:s=>flsQA(s).then(answer=>window.__fnsReply(...answer))};
    if(PLATFORM==='windows'){window.chrome ||= {};window.chrome.webview=endpoint;}
    else window.webkit={messageHandlers:{fns:endpoint}};
    window.externalFlsQA=[];
    window.open=(url,...other)=>{externalFlsQA.push(String(url));return null};
    const mount=(root,host)=>{
        const brush=document.createElement('button');brush.type='button';brush.textContent='Кисть';
        const label=document.createElement('span');label.className='qa-app-copy';
        const canvas=document.createElement('canvas');
        canvas.width=16;canvas.height=16;
        canvas.style.cssText='display:block;width:100%;height:100%;object-fit:contain;touch-action:none';
        const stage=document.createElement('div');stage.style.cssText='flex:1;min-height:0';
        stage.append(canvas);root.append(brush,label,stage);
        let source='';
        let stamp=0;
        const c=canvas.getContext('2d');
        return {canvas,sync(props,busy){
            brush.disabled=busy;label.textContent=props.preview_text||'';
            const src=host.asset(props.preview_asset_id);
            if(!src||src===source)return;
            source=src;const token=++stamp;
            const image=new Image();image.onload=()=>{if(token===stamp)c.drawImage(image,0,0)};image.src=src;
        },begin(){},preview(){},end(){}};
    };
    window.FnsBuiltinViews=new Map([['fls_editor',mount],['future_editor',mount]]);
})()"""


def exercise(browser, html, platform, kind):
    legacy = kind=="fls_editor"
    title = KINDS[kind]
    ids = [("fls_" if legacy else "png_")+hashlib.sha256(data).hexdigest() for data in ART]
    png = dict(zip(ids,ART))
    workspace = copy.deepcopy(SEED)
    current = []
    calls = []
    canvas_messages = []
    requests = []
    unexpected = []
    errors = []

    def result(req):
        kinds=[{"kind":key,"title":value,"trust":"builtin_native"} for key,value in KINDS.items()]
        assets={asset:"fns-png:"+asset for m in current if (asset:=m["state"].get("preview_asset_id"))}
        return {
            "boardId":req.get("boardId"),"modules":copy.deepcopy(current),"moduleLinks":[],
            "assetIds":list(assets),"assets":assets,"kinds":kinds,
            "views":[{"id":m["id"],"title":KINDS[m["kind"]],"ports":PORTS,"presentation":"overlay",
                      "view":{"component":m["kind"],"props":copy.deepcopy(m["state"])}} for m in current]
        }

    def ipc(raw):
        nonlocal workspace, current
        msg=json.loads(raw)
        cmd=msg["cmd"]
        data=msg.get("data")
        calls.append(cmd)
        if cmd=="load":
            answer=workspace
        elif cmd=="save":
            workspace=data
            answer=None
        elif cmd=="canvas":
            req=data
            canvas_messages.append(req)
            op=req["op"]
            if op=="open":
                current=copy.deepcopy(req.get("modules",[]))
            elif op=="create":
                assert req["kind"]==kind
                state={"width":16,"height":16,"tool":"brush"}
                state.update({"preview_asset_id":ids[0]} if legacy else {"preview_text":CAPTION})
                current.append({"id":req["id"],"kind":kind,"pos":req["pos"],
                                "size":{"x":570,"y":380},"mode":"Normal","version":1,"state":state})
            elif op=="action" and req["action"]=="close":
                assert any(m["id"]==req["id"] for m in current)
                current=[m for m in current if m["id"]!=req["id"]]
            elif op=="pointer" and req["phase"]=="up":
                next(m for m in current if m["id"]==req["id"])["state"]["preview_asset_id"]=ids[1]
            answer=result(req)
        elif cmd=="getAutostart":
            answer={"supported":False,"enabled":False}
        else:
            answer=None
        return [msg["id"],True,answer]

    def serve(route):
        url=route.request.url
        if url==APP:
            route.fulfill(content_type="text/html; charset=utf-8",body=html)
            return
        parts=urlparse(url)
        asset=parts.path.rsplit("/",1)[-1]
        if parts.hostname=="localhost" and parts.path==f"/canvas-assets/{BOARD}/{asset}" and asset in png:
            requests.append(asset)
            route.fulfill(content_type="image/png", body=png[asset])
        else:
            unexpected.append(url)
            route.abort()

    ctx=browser.new_context(viewport={"width":1200,"height":810},service_workers="block")
    page=ctx.new_page()
    page.set_default_timeout(5000)
    page.expose_function("flsQA",ipc)
    page.add_init_script(INIT.replace("PLATFORM",json.dumps(platform)))
    page.route("**/*",serve)
    page.on("pageerror",lambda e: errors.append(str(e)))
    loc=page.locator
    dialog=loc("dialog.fns-app-dialog")
    node=loc(f'[data-module-kind="{kind}"]')
    thumb=node.locator(".fns-app-thumbnail")
    image=thumb.locator(".fns-app-preview")
    draw=dialog.locator("canvas")
    caption=thumb.locator(".fns-app-thumbnail-copy")
    def enter_board():
        loc(f'.bcard[data-id="{BOARD}"] .bopen').click()
        expect(loc("#hub")).to_be_hidden()
    def saved():
        page.wait_for_function("() => persisted === revision && !pendingJobs.size && !savePending")
    def zoom_to(factor):
        m,=current
        center=[m["pos"][k]+m["size"][k]/2 for k in ("x","y")]
        page.evaluate("([x,y,z])=>centerOn(x,y,z)",[*center,factor])
    def view():
        return page.evaluate("() => ({transform:board.style.transform, zoom,panX,panY})")
    def src_id(asset):
        expect(image).to_have_attribute("src",f"./canvas-assets/{BOARD}/{asset}")
        assert image.evaluate("async image=>{await image.decode();return image.naturalWidth===16}")
        expect(image).to_be_visible()
    def check_px(expected):
        page.wait_for_function(
            """([selector,color])=>{
                const c=document.querySelector(selector);
                return c?.getContext('2d').getImageData(8,8,1,1).data.join(',')===color;
            }""",arg=["dialog.fns-app-dialog canvas",expected])

    try:
        page.goto(APP)
        page.wait_for_function("()=>started && window.fnsWin.desktopSlim")
        enter_board()
        wrap=loc("#wrap").bounding_box()
        page.mouse.click(wrap["x"]+wrap["width"]*.39,wrap["y"]+wrap["height"]*.31,button="right")
        loc(f'.fns-canvas-add-menu [data-kind="{kind}"]').click()
        expect(thumb).to_be_visible()
        if legacy:
            src_id(ids[0])
        else:
            expect(image).to_be_hidden()
        if not legacy:
            expect(caption).to_be_visible()
            expect(caption).to_have_text(CAPTION)
            assert caption.evaluate("el=>el.childElementCount===0")
        assert not dialog.is_visible()
        assert not node.get_by_role("button",name="Кисть").is_visible()
        normal=thumb.bounding_box()
        assert normal and normal["width"]>100,normal

        zoom_to(.01)
        expect(thumb).to_be_visible()
        tiny=thumb.bounding_box()
        assert tiny and 0<tiny["width"]<=normal["width"]*.03,tiny
        zoom_to(.075)
        compact=thumb.bounding_box()
        assert compact and 0<compact["width"]<normal["width"]*.20,compact
        assert not node.locator(".fns-canvas-frame-actions").is_visible()
        if legacy:
            src_id(ids[0])
        else:
            expect(image).to_be_hidden()
        if not legacy:
            expect(caption).to_be_hidden()
        original=view()
        ids_before=[m["id"] for m in current]
        mark=len(canvas_messages)
        thumb.click()
        expect(dialog).to_be_visible()
        assert dialog.get_attribute("open") is not None
        expect(dialog).to_have_attribute("aria-label", title)
        bounds=dialog.bounding_box()
        assert bounds and abs(bounds["x"]+bounds["width"]/2-600)<4,bounds
        assert abs(bounds["y"]+bounds["height"]/2-405)<4,bounds
        assert bounds["width"]>compact["width"]*5
        expect(draw).to_be_visible()
        check_px("10,40,210,255" if legacy else "0,0,0,0")
        if not legacy:
            expect(dialog.locator(".qa-app-copy")).to_have_text(CAPTION)
        assert view()==original and len(canvas_messages)==mark

        # Real pointer gesture in the centered editor is not board pan.
        box=draw.bounding_box()
        x=box["x"]+box["width"]*.43
        y=box["y"]+box["height"]*.49
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+18,y+28,steps=6)
        page.mouse.up()
        page.wait_for_function("() => !window.fnsCanvasModules.owns()")
        assert view()==original
        pointer=[r for r in canvas_messages[mark:] if r["op"]=="pointer"]
        assert [r["phase"] for r in pointer]==["down","up"],pointer
        assert all(r["id"]==ids_before[0] and r["space"]=="raster" and r["camera"]["zoom"]==1 for r in pointer),pointer
        check_px("190,40,10,255")
        saved()
        saved_module,=workspace["boards"][0]["modules"]
        assert saved_module["id"]==ids_before[0] and saved_module["mode"]=="Normal"
        assert saved_module["state"]["preview_asset_id"]==ids[1]
        if not legacy:
            assert saved_module["state"]["preview_text"]==CAPTION
        page.mouse.wheel(0,-400)
        page.wait_for_timeout(40)
        assert view()==original

        # Escape and close return the same card and cannot delete or resize it.
        mark=len(canvas_messages)
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        page.wait_for_function("() => !document.querySelector('dialog.fns-app-dialog[open]')")
        assert view()==original
        src_id(ids[1])
        expect(thumb).to_be_focused()
        thumb.click()
        check_px("190,40,10,255")
        dialog.locator("[data-app-dismiss]").click()
        expect(dialog).to_be_hidden()
        assert len(canvas_messages)==mark and [m["id"] for m in current]==ids_before
        assert view()==original
        src_id(ids[1])

        page.reload()
        page.wait_for_function("()=>started")
        enter_board()
        expect(node).to_have_attribute("data-module-id",ids_before[0])
        zoom_to(.075)
        src_id(ids[1])
        thumb.click()
        check_px("190,40,10,255")
        dialog.locator("[data-app-dismiss]").click()
        expect(dialog).to_be_hidden()
        # Miniature can be removed either by context menu (also at distant zoom)
        # or a visible board button. Neither a normal dismissal nor cancel deletes.
        marker=len(canvas_messages)
        thumb.click(button="right")
        loc('.fns-canvas-add-menu [data-remove-module]').click()
        confirm=loc('dialog.fns-module-removal')
        expect(confirm).to_be_visible()
        expect(confirm.get_by_role('button',name='Отмена')).to_be_focused()
        page.keyboard.press('Escape')
        expect(confirm).to_be_hidden()
        assert len(current)==1 and not any(m["op"]=="action" for m in canvas_messages[marker:])
        zoom_to(1)
        node.get_by_role('button',name='Удалить с доски').click()
        expect(confirm).to_be_visible()
        confirm.get_by_role('button',name='Удалить с доски').click()
        expect(node).to_have_count(0)
        saved()
        assert [m["id"] for m in canvas_messages[marker:] if m["op"]=="action" and m["action"]=="close"]==ids_before
        assert workspace["boards"][0].get("modules",[])==[]
        page.reload()
        page.wait_for_function("()=>started")
        enter_board()
        expect(node).to_have_count(0)
        assert len(ctx.pages)==1 and not page.evaluate("externalFlsQA")
        assert not any(cmd in {"openBrowser","openExternal","launchFls","run","open_process"} for cmd in calls),calls
        assert ids[1] in requests
        if legacy:
            assert ids[0] in requests
        assert not unexpected and not errors,(unexpected,errors)
    finally:
        ctx.close()


if __name__=="__main__":
    root=Path(__file__).resolve().parents[2]
    path=Path(sys.argv[1]) if len(sys.argv)>1 else root/"assets/index.html"
    html=path.read_text("utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
            for platform in ("windows","linux"):
                for kind in KINDS:
                    exercise(browser,html,platform,kind)
                    print(f"PASS: {platform}/{kind}, shrinking preview, local editor, camera isolation, Escape, close, reload")
