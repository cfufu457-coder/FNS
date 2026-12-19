"""Public FNS renderer: verify project-file controls on an unrelated synthetic trusted bundle.

The front-end is the exact packaged HTML, under its normal CSP; no private
module or path is needed. Native file picker replies are deliberately mocked
here; the complementary IPC test exercises the actual Rust codecs and host.
"""
import copy
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

APP = "https://localhost/index.html"
INIT = """(() => {
    // Accelerate only the normal IPC deadline, not the picker completion. A
    // file dialog may stay open longer than the ordinary 45-second timeout.
    const realTimeout=window.setTimeout.bind(window);
    window.qaDelayPicker=false;
    window.setTimeout=(fn,ms,...a)=>realTimeout(fn,window.qaDelayPicker&&ms===45000&&(new Error).stack.includes("canvasProject")?1:ms,...a);
    const transport={postMessage:s=>sendRequest(s).then(answer=>{
        if(window.qaDelayPicker&&JSON.parse(s).cmd==='canvas_project'){
            window.qaFinishPicker=()=>window.__fnsReply(...answer);
        }else window.__fnsReply(...answer);
    })};
    if(PLATFORM==='windows'){window.chrome ||= {};window.chrome.webview=transport}
    else window.webkit={messageHandlers:{fns:transport}};
    const mount=(root,host)=>{
        const title=document.createElement('span');title.dataset.projectTitle='';
        root.append(title);
        function add(id,op,format){
            const button=document.createElement('button');button.textContent=id;button.dataset.project=id;root.append(button);
            button.addEventListener('click',async()=>{try{const result=await host.projectFile(op,format);document.body.dataset.lastResult=String(result)}catch(e){document.body.dataset.lastResult="rejected"};document.body.dataset.replies=String(1+Number(document.body.dataset.replies||0))});
        }
        add('open','open','ora');add('save','save','ora');add('invalid','open','bogus');
        return {sync(props){title.textContent=props.preview_text||''},begin(){},preview(){},end(){}};
    };
    window.FnsBuiltinViews=new Map([['generic_file_editor',mount]]);
    window.open=()=>{throw new Error('module tried to launch another window')};
})();"""

def test(browser,html,platform):
    workspace={"boards":[{"id":"board","name":"Board","x":20,"y":40,"notes":[],"links":[]}],"boardLinks":[],"settings":{"lang":"ru","transition":False,"cutsceneOn":False,"cfufixEnabled":False}}
    current=[]; project=[]; next_result="cancel"; errors=[]
    def snapshot(request,commit):
        kinds=[{"kind":"generic_file_editor","title":"QA editor","trust":"builtin_native","presentation":"overlay"}]
        return dict(boardId=request["boardId"],kinds=kinds,modules=copy.deepcopy(current),moduleLinks=[],assetIds=[],assets={},committed=commit,
                    views=[{"id":s["id"],"title":"QA editor","presentation":"overlay","ports":[],
                            "view":{"component":"generic_file_editor","props":copy.deepcopy(s["state"])}} for s in current])
    def ipc(raw):
        nonlocal workspace,current
        msg=json.loads(raw);cmd=msg["cmd"];data=msg.get("data"); out=None
        if cmd=="load":out=workspace
        elif cmd=="save":workspace=data
        elif cmd=="getAutostart":out={"supported":False,"enabled":False}
        elif cmd=="canvas":
            op=data["op"]
            if op=="open":current=copy.deepcopy(data.get("modules",[]))
            elif op=="create":
                current.append(dict(id=data["id"],kind="generic_file_editor",mode="Normal",version=1,pos=data["pos"],size={"x":600,"y":400},state={"preview_text":"Before"}))
            out=snapshot(data,op=="create") if op!="catalog" else {"kinds":[{"kind":"generic_file_editor","title":"QA editor","trust":"builtin_native"}]}
        elif cmd=="canvas_project":
            project.append(data)
            assert set(data)=={"boardId","id","operation","format"} and data["format"]=="ora"
            assert data["id"]==current[0]["id"] and data["boardId"]=="board"
            if next_result=="reject":return [msg["id"],False,"Нет доступа к проекту"]
            if next_result=="cancel":out=False
            elif data["operation"]=="save":out=True
            elif next_result=="wrong-board":
                out=snapshot(data,True);out["boardId"]="a-different-board";out["modules"][0]["state"]["preview_text"]="Wrong!"
            elif next_result=="valid":
                current[0]["state"]["preview_text"]="Пример с ё";out=snapshot(data,True)
            else:raise AssertionError(next_result)
        return [msg["id"],True,out]
    ctx=browser.new_context(viewport={"width":1200,"height":850},service_workers="block")
    try:
        page=ctx.new_page();page.set_default_timeout(5000);page.expose_function("sendRequest",ipc)
        page.add_init_script(INIT.replace("PLATFORM",json.dumps(platform)));page.on("pageerror",lambda e: errors.append(str(e)))
        page.route("**/*",lambda route:route.fulfill(content_type="text/html; charset=utf-8",body=html) if route.request.url==APP else route.abort())
        page.goto(APP);page.wait_for_function("()=>started && window.fnsWin.desktopSlim")
        loc=page.locator;loc('.bcard[data-id="board"] .bopen').click()
        box=loc("#wrap").bounding_box();page.mouse.click(box["x"]+box["width"]*.42,box["y"]+box["height"]*.39,button="right")
        loc('.fns-canvas-add-menu [data-kind="generic_file_editor"]').click()
        card=loc('[data-module-kind="generic_file_editor"]');card.locator('.fns-app-thumbnail').click()
        dialog=loc("dialog.fns-app-dialog");expect(dialog).to_be_visible()
        expect(dialog.locator("[data-project-title]")).to_have_text("Before")
        def click(action,expectation):
            count=page.evaluate("Number(document.body.dataset.replies||0)")
            dialog.locator('[data-project="'+action+'"]').click()
            page.wait_for_function("n=>Number(document.body.dataset.replies)===n+1",arg=count)
            assert page.evaluate("document.body.dataset.lastResult")==str(expectation).lower()
        next_result="cancel";click("open",False);click("save",False)
        count=len(project);click("invalid",False);assert len(project)==count
        expect(dialog.locator("[data-project-title]")).to_have_text("Before")
        next_result="reject";click("open","rejected")
        next_result="wrong-board";click("open","rejected")
        expect(dialog.locator("[data-project-title]")).to_have_text("Before")
        next_result="valid";click("save",True);click("open",True)
        page.wait_for_function("()=>persisted===revision&&!pendingJobs.size&&!savePending")
        page.evaluate("()=>{window.qaDelayPicker=true;window.qaFinishPicker=null}")
        dialog.locator('[data-project="save"]').click()
        page.wait_for_function("()=>typeof window.qaFinishPicker==='function'")
        page.wait_for_timeout(20)
        dialog.locator("[data-app-dismiss]").click()
        expect(dialog).to_be_visible()
        expect(dialog.locator("[data-app-dismiss]")).to_be_disabled()
        page.evaluate("()=>{window.qaDelayPicker=false;window.qaFinishPicker()}")
        expect(dialog).to_be_hidden()
        card.locator(".fns-app-thumbnail").click()
        expect(dialog).to_be_visible()
        expect(dialog.locator("[data-project-title]")).to_have_text("Пример с ё")
        dialog.locator("[data-app-dismiss]").click();expect(dialog).to_be_hidden()
        page.wait_for_function("()=>persisted===revision&&!pendingJobs.size&&!savePending")
        assert workspace["boards"][0]["modules"][0]["state"]["preview_text"]=="Пример с ё"
        expect(card.locator(".fns-app-thumbnail-copy")).to_have_text("Пример с ё")
        expect(card.locator('.fns-canvas-frame-actions [data-action=close]')).to_be_enabled()
        assert len(ctx.pages)==1 and not errors,errors
    finally:ctx.close()

if __name__=="__main__":
    path=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/"assets/index.html"
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
            for platform in ("windows","linux"):
                test(browser,path.read_text(encoding="utf-8"),platform)
                print("PASS:",platform,"project file cancel, reject, foreign board, invalid format, save, open, no extra window")
