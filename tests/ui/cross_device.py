"""Desktop→Android→desktop backup and document regression with real Rust engine.

Only WebView transport and OS dialogs are stubbed. All file bytes are produced
and consumed by the shipped renderer + core in isolated temporary directories.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import hashlib
import json
import os
import re
import sys
import time

# The existing regression's pipe harness supplies deterministic Rust responses.
HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1] if (HERE.parents[1]/"assets").is_dir() else HERE.parent/"fns-mobile"
sys.path.insert(0,str(PROJECT/"tests/ui"))
from smoke import RustHost, route_offline, APP
from playwright.sync_api import sync_playwright, expect
from atlas_ui import open_settings
from read_export import check_docx, check_pdf, check_pptx

BASE = 'Карта склада'
DUE_LABEL = 'Сверить опись к четвергу'
FONT_TAG = "Офлайн почерк"
TIME = datetime(2026,12,16,10,5,tzinfo=timezone(timedelta(hours=7)))


SKETCH = [
    {"type":kind, "color":"#82345f", "width":width, "points":points}
    for kind, width, points in [
        ("pen", 1, [[7900,8001],[7940,7990],[7995,8020]]),
        ("line", 4, [[8040,7850],[8045,8130]]),
        ("rect", 8, [[8120,8010],[8210,8150]]),
        ("ellipse", 32, [[7900,8080],[8020,8190]]),
    ]
]


def check_board(board):
    assert board["sketch"] == SKETCH
    first, second = board["notes"]
    assert board["links"] == [[first["id"], second["id"]]]
    assert "Проверка" in first["html"] and "background-color:" in first["html"]
    assert "rgba(1, 2, 3, 0.004)" not in first["html"]


def workspace(fonts):
    woff=re.search(r'data:font/woff2;base64,([A-Za-z0-9+/=]+)',fonts).group(1)
    timestamp=lambda when: round(when.timestamp()*1000)
    return {
       "boards":[{"id":"north", "name":BASE, "sketch":SKETCH, "notes":[
          {"id":"n1", "x":7840, "y":7940,"html":'<b>Улика</b><br>Сверить опись к четвергу <span style="background-color: rgb(251, 191, 36)">Проверка</span>',"tpl":"paper","paperLines":False},
          {"id":"n2","x":8120,"y":8150,"html":"<i>Ключи у диспетчера</i>","tpl":"paper"}
        ],"links":[["n1","n2"]],"x":40,"y":30},
        {"id":"south","name":"Список гостей","notes":[],"links":[],"x":320,"y":40}],
       "boardLinks":[["north","south"]],
       "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,
                   "fontChoice":"custom","customFont":{"family":FONT_TAG,"encoding":"woff2","data":woff}},
       "theme":{"thread":"#b95d8c"},
       "planner":{"items":[{"id":"deadline_1","kind":"deadline","date":"2026-12-17","time":"17:30",
         "dueAt":timestamp(TIME.replace(day=17,hour=17,minute=30)), "label":DUE_LABEL,"enabled":True,"done":False,
         "boardId":"north","noteId":"n1"}]}
    }


class Device(RustHost):
    def send(self, raw):
        reply=super().send(raw)
        if reply is not None and not reply[1]:
            print("bridge returned failure:",json.loads(raw).get("cmd"),reply[2],flush=True)
        return reply

    def bind(self,page):
        page.expose_function("qaCall",self.send)
        page.add_init_script("""
        (() => {
          const endpoint = {postMessage: raw => window.qaCall(raw).then(reply=>{
            if(reply) window.__fnsReply(...reply);
          })};
          if (TYPE === 'android') window.__fnsAndroid = endpoint;
          else if (TYPE === 'windows') {window.chrome ||= {};window.chrome.webview=endpoint;}
          else window.webkit={messageHandlers:{fns:endpoint}};
        })();
        """.replace('TYPE',json.dumps(self.kind)))

    def seed(self,data):
        for i,cmd,value in [(900000,"load",None),(900001,"save",data)]:
            response = self.send(json.dumps({"id":i,"cmd":cmd,"data":value}))
            assert response[1], response

    def snapshot(self):
        return json.loads((self.root/"workspace.json").read_text("utf-8"))


def open_device(browser, html, host):
    is_android = host.kind == "android"
    ctx=browser.new_context(viewport={"width":393 if is_android else 1440,"height":864 if is_android else 920},
        timezone_id="Asia/Novosibirsk",locale="ru-RU",is_mobile=is_android,has_touch=is_android,service_workers="block")
    page=ctx.new_page()
    page.set_default_timeout(10000)
    page.clock.set_fixed_time(TIME)
    host.bind(page)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda d:(errors.append(d.message),d.dismiss()))
    page.route("**/*",lambda r:route_offline(r,html,None))
    page.goto(APP)
    expect(page.locator("#newBoard")).to_be_visible()
    assert page.evaluate("window.fnsWin.platform")==host.kind
    return page, errors


def tap(page, sel):
    if page.evaluate("window.fnsWin.platform") == "android":
        # The empty workspace has a dedicated import action. Board exports
        # are inside the compact menu, not the desktop toolbar.
        if sel == "#importBtn" and page.locator("#fmImport").is_visible():
            sel = "#fmImport"
        elif sel in ("#shareBtn", "#fnsDocBoard", "#importBtn") and not page.locator(sel).is_visible():
            page.locator("#navToggle").tap()
        page.locator(sel).tap()
    else:
        page.locator(sel).click()


def transfer_out(page,host):
    expect(page.locator("#workspaceExport")).to_have_count(1)
    open_settings(page)
    tap(page,"#workspaceExport")
    expect(page.locator("#workspaceTransferStatus")).to_contain_text(re.compile("сохранена|saved",re.I))
    p=host.root/"export.fns-backup.json"
    assert p.is_file()
    content=json.loads(p.read_bytes())
    assert content["app"]=="FNS" and content["format"]=="fns-workspace" and content["version"]==1
    check_board(next(q for q in content["boards"] if q["name"]==BASE))
    return p.read_bytes()


def transfer_in(page,backup):
    with page.expect_file_chooser() as picker:
        tap(page,"#importBtn")
    picker.value.set_files({"name":"FNS-2026-12-16.fns-backup.json","mimeType":"application/json","buffer":backup})
    status=page.locator("#workspaceTransferStatus")
    expect(status).to_contain_text(re.compile("добавлена|imported",re.I))


def check_doc_controls(page,host):
    expect(page.locator("#fnsSketchLayer")).to_have_count(1)
    assert page.evaluate("window.fnsSketch.current()") == SKETCH
    tap(page, "#shareBtn")
    expect(page.locator("#shareBtn")).to_be_enabled()
    single = json.loads((host.root / "export.fns.json").read_bytes())
    assert single["app"] == "FNS"
    check_board(single["board"])
    print("ok: single board export preserves drawings, linked notes and inline highlights")
    for fmt in ("pdf","docx","pptx"):
        tap(page,"#fnsDocBoard")
        expect(page.locator("#fnsDocExport")).to_be_visible()
        page.locator("#fnsDocExportFormat").select_option(fmt)
        tap(page,"#fnsDocSave")
        target=host.root/f"export.{fmt}"
        deadline=time.monotonic()+8
        while not target.exists() and time.monotonic()<deadline:
            page.wait_for_timeout(30)
        assert target.is_file(),(fmt,host.events)
        extracted,_={"pdf":check_pdf,"docx":check_docx,"pptx":check_pptx}[fmt](target)
        assert BASE in extracted and "Ключи у диспетчера" in extracted,(fmt,extracted)
    print("ok: actual Android-style board UI file actions write all three document formats via Rust")


def run(project,exe):
    assets=project/"assets"
    html=(assets/"index.html").read_text("utf-8")
    print("input sha256:",hashlib.sha256(html.encode()).hexdigest())
    state=workspace((assets/"fonts.css").read_text("utf-8"))
    with sync_playwright() as pw, TemporaryDirectory(prefix="fns-desktop-") as source, \
         TemporaryDirectory(prefix="fns-android-") as mobile, TemporaryDirectory(prefix="fns-existing-") as existing:
        engine = "WEBKIT" if os.environ.get("WEBKIT") else "CHROMIUM"
        b = getattr(pw, engine.lower()).launch(headless=True, executable_path=os.environ.get(engine))
        hosts=[Device(exe,p,k) for p,k in [(source,"windows"),(mobile,"android"),(existing,"linux")]]
        pc,phone,pc2=hosts
        try:
            pc.seed(state)
            phone.seed({"boards":[],"boardLinks":[],"settings":{"lang":"ru","askTrain":False,"transition":False,"cutsceneOn":False}})
            existing_alarm=dict(state["planner"]["items"][0],id="private_alarm",boardId=None,noteId=None,label="Свой сигнал")
            pc2.seed({"boards":[{"id":"local","name":"Локальная","notes":[],"links":[]}],
                      "boardLinks":[],"settings":{"lang":"en","transition":False,"askTrain":False,"cutsceneOn":False,"fontChoice":"note-mono"},
                      "planner":{"items":[existing_alarm]}})
            source_page,e1=open_device(b,html,pc)
            backup=transfer_out(source_page,pc)
            assert pc.snapshot()["planner"]["items"][0]["enabled"] is True
            mobile_page,e2=open_device(b,html,phone)
            transfer_in(mobile_page,backup)
            n=phone.snapshot()
            assert len(n["boards"])==2 and len(n["boardLinks"])==1
            by_name={q["name"]:q for q in n["boards"]}
            nb=by_name[BASE]
            check_board(nb)
            deadline,=n["planner"]["items"]
            assert deadline["dueAt"]==state["planner"]["items"][0]["dueAt"]
            assert deadline["enabled"] is False and deadline["boardId"]==nb["id"]
            assert deadline["noteId"]==nb["notes"][0]["id"]
            assert n["settings"]["customFont"]==state["settings"]["customFont"]
            assert n["theme"]["thread"]=="#b95d8c"
            expect(mobile_page.locator("body")).to_have_attribute("data-note-font","custom")
            mobile_page.reload()
            expect(mobile_page.locator(".bcard")).to_have_count(2)
            expect(mobile_page.locator("body")).to_have_attribute("data-note-font","custom")
            newer_backup=transfer_out(mobile_page,phone)
            tap(mobile_page,"#fnsPhoneSettingsClose")
            expect(mobile_page.locator("#themePanel")).not_to_be_visible()
            tap(mobile_page,".bcard:first-of-type .bopen")
            expect(mobile_page.locator("#lines line")).to_have_count(1)
            check_doc_controls(mobile_page,phone)

            desk_again_page,e3=open_device(b,html,pc2)
            transfer_in(desk_again_page,newer_backup)
            merged=pc2.snapshot()
            assert len(merged["boards"])==3
            check_board(next(q for q in merged["boards"] if q["name"]==BASE))
            assert merged["boards"][0]["name"]=="Локальная"
            assert merged["settings"]["lang"]=="en" and merged["settings"]["fontChoice"]=="note-mono"
            old,copy=merged["planner"]["items"]
            assert old==existing_alarm and copy["enabled"] is False
            assert len(merged["boardLinks"])==1
            assert not (e1 or e2 or e3),(e1,e2,e3)
            print("PASS: original PC data untouched; drawings, highlights, graph, custom font, theme and linked date on phone; merge preserves existing desktop configuration and local alarms")
        finally:
            b.close()
            for h in hosts:
                h.close()


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("project",type=Path)
    cli.add_argument("harness",type=Path)
    opts=cli.parse_args()
    run(opts.project,opts.harness)
