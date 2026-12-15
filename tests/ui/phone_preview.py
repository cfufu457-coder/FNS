"""Actual responsive renderer screenshots; Android chrome/system bars omitted."""
from datetime import datetime, timezone, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import argparse
import base64
import hashlib
import json
import os

HOME = "https://localhost/index.html"
TZ=timezone(timedelta(hours=7))
NOW=datetime(2026,12,16,10,5,tzinfo=TZ)


def ms(when):
    return int(when.timestamp()*1000)


def fixture():
    def note(i,x,y,label,details,flag=None,rot=0):
        return {"id":i,"html":f"<b>{label}</b><br/>{details}","x":x,"y":y,"w":230,"flag":flag,"bg":flag,"rot":rot,
                "tpl":"purple","updated":ms(NOW),"created":ms(NOW)}
    def event(i,kind,label,h,m,note_id=None):
        return {"id":i,"kind":kind,"label":label,"date":"2026-12-16","time":f"{h:02d}:{m:02d}",
                "dueAt":ms(NOW.replace(hour=h,minute=m)),"enabled":True,"done":False,
                "boardId":"case" if note_id else None,"noteId":note_id}
    return {
        "boards":[{"id":"case","name":"Дело «Север»","notes":[
            note("record",7790,7830,"Записи с камер","Запросить до 18:30","#7c3aed",-2),
            note("witness",7960,8090,"Свидетель","Созвон в 20:00","#db2777",1.3),
            note("map",7770,8320,"Карта района","Проверить мастерскую","#2563eb",-1.3)
        ],"links":[["record","witness"],["witness","map"]],"x":40,"y":30}],
        "boardLinks":[],
        "settings":{"lang":"ru","transition":False,"askTrain":False,"cutsceneOn":False,"fontChoice":"classic"},
        "planner":{"items":[event("deadline","deadline","Запросить записи с камер",18,30,"record"),
                             event("alarm","alarm","Созвон со свидетелем",20,0,"witness")]}
    }


def pnguri(path):
    return "data:image/png;base64,"+base64.b64encode(path.read_bytes()).decode()


def render(html_path,fonts_path,out):
    out.mkdir(parents=True,exist_ok=True)
    html=html_path.read_text('utf-8')
    fonts=fonts_path.read_text('utf-8')
    print("input sha256:",hashlib.sha256(html_path.read_bytes()).hexdigest())
    state=fixture()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM"))
        ctx=browser.new_context(viewport={"width":393,"height":864},is_mobile=True,has_touch=True,
                                device_scale_factor=2,locale="ru-RU",timezone_id="Asia/Novosibirsk",
                                service_workers="block")
        page=ctx.new_page()
        page.clock.set_fixed_time(NOW)
        page.add_init_script("""
        (() => {
          const state = STATE;
          let seed = 8226911;
          Math.random = () => {seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
          const frame = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame=fn=>fn.name==='frame'?0:frame(fn);
          window.__fnsAndroid = {postMessage(raw){
            const {id,cmd}=JSON.parse(raw);
            const data = cmd==='load'?state:cmd==='syncReminders'?{available:true,exact:false}:null;
            setTimeout(()=>window.__fnsReply(id,true,data),0);
          }};
        })();
        """.replace("STATE",json.dumps(state,ensure_ascii=True)))
        page.route("**/*", lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
                    if r.request.url==HOME else r.abort())
        errors=[]
        page.on("pageerror", lambda e:errors.append(str(e)))
        page.goto(HOME)
        page.locator(".bopen").tap()
        expect(page.locator(".note")).to_have_count(3)
        page.locator("#zoomOut").tap()
        page.locator("#zoomOut").tap()
        expect(page.locator("#zoomPct")).to_have_text("64%")
        # Pan the real visible canvas so all sample cards are comfortably framed.
        b=page.locator("#wrap").bounding_box()
        page.mouse.move(350,b["y"]+90)
        page.mouse.down()
        page.mouse.move(299,b["y"]-31,steps=6)
        page.mouse.up()
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(200)
        for card in page.locator(".note").all():
            rect=card.bounding_box()
            assert rect and rect["y"] >= b["y"] and rect["x"]>=0 and rect["x"]+rect["width"] <= 394,rect
        s1=out/"android-board.png"
        page.screenshot(path=str(s1),animations="disabled",caret="hide")
        page.locator("#planner-launch-toolbar").tap()
        expect(page.locator("#fnsPlannerDialog")).to_be_visible()
        expect(page.locator("#planner-heading")).to_have_text("Календарь")
        expect(page.locator("[data-planner-id=deadline]")).to_contain_text("Запросить записи")
        expect(page.locator("[data-planner-id=alarm]")).to_contain_text("Созвон")
        s2=out/"android-calendar.png"
        page.screenshot(path=str(s2),animations="disabled",caret="hide")
        assert not errors,errors
        ctx.close()

        # Simple annotated side-by-side of actual screenshots. No mock elements.
        content=f"""<!doctype html><meta charset="utf-8"><html lang="ru"><style>{fonts}
        *{{box-sizing:border-box}}body{{margin:0;color:#f5eeff;background:#150d24;font:600 16px Montserrat,sans-serif}}
        main{{padding:30px;width:872px;margin:auto}}
        header{{display:flex;align-items:center;gap:15px;margin-bottom:26px}}
        h1{{margin:0;font:700 29px Montserrat,sans-serif;letter-spacing:-.7px}}
        .brand{{padding-right:17px;border-right:1px solid #674982;font-size:28px;color:#ce95ff;font-weight:700}}
        .columns{{display:flex;gap:26px}}
        figure{{width:393px;margin:0}}
        figcaption{{font-size:17px;margin-bottom:10px;color:#e0caf6}}
        img{{display:block;width:393px;height:864px;border-radius:12px;box-shadow:0 6px 24px #080513}}
        </style><main><header><span class="brand">FNS</span><h1>Интерфейс для Android</h1></header>
        <div class="columns"><figure><figcaption>Доска и связанные заметки</figcaption><img src="{pnguri(s1)}"></figure>
        <figure><figcaption>Календарь, сроки и будильники</figcaption><img src="{pnguri(s2)}"></figure></div></main></html>"""
        page=browser.new_page(viewport={"width":872,"height":1000},device_scale_factor=2)
        page.set_content(content)
        page.evaluate("document.fonts.ready")
        composite=out/"FNS-Android-preview.png"
        page.locator("main").screenshot(path=str(composite),animations="disabled")
        browser.close()
        print(composite,composite.stat().st_size, hashlib.sha256(composite.read_bytes()).hexdigest())


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html",type=Path)
    cli.add_argument("fonts",type=Path)
    cli.add_argument("out",type=Path)
    args=cli.parse_args()
    render(args.html,args.fonts,args.out)
