"""Disposable FNS stamp compatibility smoke: native transport + browser preview."""
import argparse
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


BASE = {"boards":[], "boardLinks":[], "settings":{"lang":"ru","transition":False,
         "askTrain":False,"cutsceneOn":False,"cfufixEnabled":False}}
OLD_DAY = {"title":"Локальный день","text":"оставить","image":None,"checks":[]}
NEW_DAY = {"title":"День из копии","text":"перенести","image":None,"checks":[{"id":"test","text":"штрих","done":True}]}
DAY = "2026-12-16"
STAMP = {"type":"pen","tip":"stamp","brush":"solid","color":"#12ac88","width":19,"opacity":83,
         "layer":0,"points":[[8083,8051],[8321,8128]],"stamp":{"w":2,"h":3,"a":"QIB//3AA"},"spacing":37}
SCENE = {**BASE,"days":{DAY:NEW_DAY},"boards":[{"id":"test","name":"Штамп",
         "sketch":[STAMP, {**STAMP,"layer":3,"stamp":{"w":1,"h":1,"a":"gA=="}}],
         "sketchLayers":[{"id":0,"visible":True,"name":"Основа"},{"id":3,"visible":False,"name":"Штамп скрытый"}],
         "notes":[{"id":"n","html":"<b>Запись</b>","cardColor":"#33aa77","fontStyle":{"family":"serif"}}],"links":[]}]}


def direct(host, cmd, data=None, mark=100000):
    reply = host.send(json.dumps({"id":mark,"cmd":cmd,"data":data}))
    assert reply is not None, cmd
    return reply


def main(args):
    sys.path.insert(0,str(args.src/"tests/ui"))
    from cross_device import Device, open_device
    from smoke import APP, route_offline
    from storage_transfer import transfer

    def send(page, data):
        return transfer(page, json.dumps(data,ensure_ascii=False).encode("utf-8"))

    def read_html(root):
        data = (root/"assets/index.html").read_bytes()
        print(f"{root.name} renderer SHA-256 {hashlib.sha256(data).hexdigest()}",flush=True)
        return data.decode()

    new_html, old_html = read_html(args.src), read_html(args.prior)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        with TemporaryDirectory(prefix="fns-stamp-src-") as source, TemporaryDirectory(prefix="fns-stamp-dst-") as dest, TemporaryDirectory(prefix="fns-stamp-old-") as prior:
            new, copy, old = (Device(args.ipc,source,"windows"),Device(args.ipc,dest,"android"),
                              Device(args.prior_ipc,prior,"windows"))
            try:
                new.seed(SCENE)
                copy.seed({**BASE,"days":{DAY:OLD_DAY}})
                page, errors = open_device(browser,new_html,new)
                page.evaluate("enterBoard(db.boards[0])")
                page.wait_for_function("fnsSketch.current().length===2")
                assert page.evaluate("fnsSketch.current()[0]") == STAMP
                page.evaluate("exportBoard()")
                board = json.loads((new.root/"export.fns.json").read_bytes())
                page.evaluate("exportWorkspace()")
                backup = json.loads((new.root/"export.fns-backup.json").read_bytes())
                assert board["version"] == 3 and backup["version"] == 4
                assert board["board"]["sketch"] == backup["boards"][0]["sketch"]
                assert board["board"]["sketch"][0] == STAMP
                assert board["board"]["sketchLayers"] == SCENE["boards"][0]["sketchLayers"]
                assert backup["days"][DAY]["text"] == NEW_DAY["text"]
                assert not errors, errors
                page.context.close()

                receiving, errors = open_device(browser,new_html,copy)
                for data in (backup,backup,board):
                    assert send(receiving,data) is None
                receiving.reload()
                receiving.wait_for_function("started")
                restored = copy.snapshot()
                assert len(restored["boards"])==3
                for item in restored["boards"]:
                    assert item["sketch"][0] == STAMP and item["notes"][0]["cardColor"] == "#33aa77"
                    assert item["sketchLayers"][1]["visible"] is False
                day = restored["days"][DAY]
                assert day["title"] == OLD_DAY["title"] and len(day["alternates"]) == 1
                assert day["alternates"][0]["checks"][0]["text"] == "штрих"
                assert not errors, errors
                receiving.context.close()
                print("PASS: actual Rust (Windows transport -> Android transport) board v3, workspace v4, exact alpha, hidden layer, card color, repeated import day merge and reopen",flush=True)

                def browser_page(html,state):
                    ctx=browser.new_context(service_workers="block",accept_downloads=True)
                    tab=ctx.new_page()
                    tab.add_init_script("localStorage.setItem('detectiveBoardsV2',JSON.stringify("+
                                        json.dumps(state,ensure_ascii=False)+"))")
                    tab.route("**/*",lambda route:route_offline(route,html,None))
                    tab.goto(APP)
                    return tab
                page=browser_page(new_html,BASE)
                page.wait_for_function("started")
                assert send(page,board) is None
                assert send(page,backup) is None
                state = page.evaluate("db")
                assert len(state["boards"])==2 and all(b["sketch"][0]==STAMP for b in state["boards"])
                for data in (
                    {**board,"version":2},
                    {**backup,"version":3},
                    {"board":board["board"]},
                    {"boards":backup["boards"]},
                ):
                    assert "не поддерживается" in send(page,data)
                    assert page.evaluate("db")==state
                malformed=deepcopy(board)
                malformed["board"]["sketch"][0]["stamp"]["w"]=99
                assert send(page,malformed) and page.evaluate("db")==state
                page.evaluate("enterBoard(db.boards[0])")
                with page.expect_download() as downloaded:
                    page.evaluate("exportBoard()")
                assert json.loads(downloaded.value.path().read_bytes())["version"]==3
                with page.expect_download() as downloaded:
                    page.evaluate("exportWorkspace()")
                assert json.loads(downloaded.value.path().read_bytes())["version"]==4
                page.context.close()
                print("PASS: standalone actual renderer exports/reads same versions; mislabeled/malformed stamps leave current workspace unchanged",flush=True)

                # Supply the good stamped bytes as if an old app starts with a
                # newer profile. Host lock exists but no user data is touched.
                primary = old.root/"workspace.json"
                safe_data = json.dumps(copy.snapshot(),ensure_ascii=False).encode("utf-8")
                primary.write_bytes(safe_data)
                reply=direct(old,"load")
                assert not reply[1] and "Запись остановлена" in reply[2]
                reply=direct(old,"save",BASE,100001)
                assert not reply[1] and "Сначала" in reply[2]
                assert primary.read_bytes()==safe_data and not (old.root/"workspace.prev.json").exists()
                for n,data in enumerate((board,backup),100002):
                    assert not direct(old,"import",{"current":BASE,"incoming":data,"name":"Test","x":40,"y":40},n)[1]
                page=browser_page(old_html,BASE)
                page.wait_for_function("started")
                before=page.evaluate("db")
                for data in (board,backup):
                    assert "не поддерживается" in send(page,data)
                    assert page.evaluate("db")==before
                page.context.close()
                page=browser_page(old_html,copy.snapshot())
                page.locator("#storageIssue").wait_for(state="visible")
                assert page.evaluate("!started && document.body.inert")
                assert page.evaluate("JSON.parse(localStorage.getItem('detectiveBoardsV2')).boards[0].sketch[0]") == STAMP
                page.context.close()
                print("PASS: old front-end and real Rust core refuse all lossy downgrade routes, with stamped workspace bytes retained",flush=True)
            finally:
                browser.close()
                for host in (new,copy,old):
                    host.close()


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--src", type=Path,required=True)
    cli.add_argument("--prior",type=Path,required=True)
    cli.add_argument("--ipc",type=Path,required=True)
    cli.add_argument("--prior-ipc",type=Path,required=True)
    main(cli.parse_args())
