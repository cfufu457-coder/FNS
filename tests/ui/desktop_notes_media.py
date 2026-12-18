"""Desktop Notes UI regression using the shipped renderer and an isolated mock IPC.

Usage: CHROMIUM=/path/to/chrome python3 tests/ui/desktop_notes_media.py [index.html] [--ipc /path/to/ipc_smoke]
Uses real browser decoding, file chooser, and a tiny synthetic WebM. With
--ipc, the Rust bridge stores it in a real test profile. The native OS video
picker and platform WebViews are not exercised.
"""
import argparse
import base64
import copy
import hashlib
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from atlas_ui import open_tray
from smoke import APP, PIXEL, RustHost

WEBM = base64.b64decode(
    "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHLTbuMU6uE"
    "ElTDZ1OsggEY7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpSrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDMWVK5ryK4B"
    "AAAAAAAAP9eBAXPFiFXrkcEwIB9RnIEAIrWcg3VuZIiBAIaFVl9WUDiDgQEj44OEHc1lAOCQsIEguoEgmoECVbCEVbmBARJUw2fXc3OfY8CAZ8iZRaOHRU"
    "5DT0RFUkSHjExhdmY2MS43LjEwM3NzsmPAi2PFiFXrkcEwIB9RZ8ihRaOHRU5DT0RFUkSHlExhdmM2MS4xOS4xMDEgbGlidnB4H0O2ddnngQCjvYEAAIAQ"
    "AwCdASogACAAAEcIhYWIhYSIAgICdaoD+AP6AghZDL0A/v1u8//itYdZxf+K3//TZPFXjP/piwCjlYEB9ACxAQAFEKwAGAAYWC/0AAhwAA=="
)
VID = "video_" + hashlib.sha256(WEBM).hexdigest()
MEDIA = APP.rsplit("/", 1)[0] + "/note-media/" + VID
CAPTION = "Материалы к заметке"
SEED = {
    "boards": [{
        "id": "test", "name": "Проверка заметок", "x": 20, "y": 45,
        "notes": [{"id":"legacy","x":7800,"y":7880,"html":"<p>Старая заметка</p>",
                   "text":"Старая заметка","w":240,"created":1760000000000,"updated":1760000000000}], "links": [],
    }],
    "boardLinks": [],
    "settings":{"lang":"ru","transition":False,"cutsceneOn":False,"askTrain":False,"cfufixEnabled":False},
}


def exercise(browser, html, platform, host=None, fixture=None):
    workspace = copy.deepcopy(SEED)
    recorded = []
    rejected = []
    failures = []
    media_requests = []
    media_available = False

    def ipc(raw):
        nonlocal workspace
        message = json.loads(raw)
        command = message["cmd"]
        recorded.append(command)
        if host is not None:
            return host.send(raw)
        if command == "load":
            response = workspace
        elif command == "save":
            workspace = message["data"]
            response = None
        elif command == "pick_note_video":
            response = {"id": VID, "mime": "video/webm", "name": "test.webm", "size": len(WEBM)}
        elif command == "getAutostart":
            response = {"supported":False, "enabled":False}
        elif command == "canvas":
            req = message["data"]
            response = {"boardId":req.get("boardId"),"modules":[],"moduleLinks":[],"kinds":[],"views":[]}
        else:
            response = None
        return [message["id"], True, response]

    def serve(route):
        url = route.request.url
        if url == APP:
            route.fulfill(content_type="text/html; charset=utf-8", body=html)
        elif url == MEDIA:
            media_requests.append(url)
            if not media_available:
                route.fulfill(status=404, body="")
                return
            headers = {"Accept-Ranges":"bytes"}
            binary = asset_file.read_bytes() if host is not None else WEBM
            asked = re.fullmatch(r"bytes=(\d+)-(\d*)", route.request.headers.get("range",""))
            if asked:
                start=int(asked[1])
                end=min(int(asked[2]),len(binary)-1) if asked[2] else len(binary)-1
                if start>end:
                    route.fulfill(status=416,headers={"Content-Range":f"bytes */{len(binary)}"})
                    return
                route.fulfill(status=206,content_type="video/webm",body=binary[start:end+1],
                              headers={**headers,"Content-Range":f"bytes {start}-{end}/{len(binary)}"})
            else:
                route.fulfill(content_type="video/webm",headers=headers,body=binary)
        elif url.startswith("blob:https://localhost/"):
            route.continue_()
        else:
            rejected.append(url)
            route.abort()

    if host is not None:
        asset_file=host.root/"note-media"/f"{VID}.webm"
        assert ipc(json.dumps({"id":9901,"cmd":"load","data":None}))[1]
        assert ipc(json.dumps({"id":9902,"cmd":"save","data":SEED}))[1]

    def snapshot():
        return json.loads((host.root/"workspace.json").read_text("utf-8")) if host is not None else workspace

    ctx = browser.new_context(viewport={"width":1280,"height":850},service_workers="block")
    page = ctx.new_page()
    page.set_default_timeout(5000)
    page.expose_function("notesQA",ipc)
    page.add_init_script("""(() => {
        const endpoint={postMessage:s=>notesQA(s).then(answer=>window.__fnsReply(...answer))};
        if(PLATFORM==='windows'){window.chrome ||= {};window.chrome.webview=endpoint;}
        else window.webkit={messageHandlers:{fns:endpoint}};
    })()""".replace("PLATFORM",json.dumps(platform)))
    page.route("**/*",serve)
    page.on("pageerror",lambda e:failures.append(str(e)))
    page.on("dialog",lambda d:(failures.append(d.message),d.dismiss()))

    loc = page.locator
    def saved():
        page.wait_for_function("() => persisted === revision && !pendingJobs.size && !savePending")

    def enter_board():
        loc('.bcard[data-id="test"] .bopen').click()
        expect(loc("#hub")).to_be_hidden()

    def legacy_gates():
        for selector in ("#navToday","#navCalendar","#fnsDocBoard","#fnsDocNote","#wipe",
                         "#fnsCfufixTour","#fnsGreeting","#guide"):
            assert not loc(selector).first.is_visible(), selector

    try:
        page.goto(APP)
        page.wait_for_function("() => started && window.fnsWin.desktopSlim")
        assert page.evaluate("fnsWin.platform") == platform
        open_tray(page)
        expect(loc("#navNotes")).to_be_visible()
        for selector in ("#fnsOpenBrowser", "#fnsSidebarExtensions", "#navSettings"):
            expect(loc(selector)).to_be_visible()
        legacy_gates()
        loc("#navNotes").click()
        expect(loc("#fnsNotes")).to_be_visible()
        expect(loc(".fns-note-preview")).to_contain_text("Старая заметка")
        page.keyboard.press("Escape")
        expect(loc("#fnsNotes")).to_be_hidden()
        enter_board()
        expect(loc('#board .note[data-id="legacy"]')).to_be_visible()
        loc("#add").click()
        editor=loc("#nfEditor")
        expect(editor).to_be_editable()
        editor.fill(CAPTION)
        photo=loc("#nfTools [data-fns-icon=photo]")
        if not photo.is_visible():
            loc("#nfMoreTools").click()
        with page.expect_file_chooser() as picker:
            photo.click()
        picker.value.set_files({"name":"pixel.png","mimeType":"image/png","buffer":PIXEL})
        image=editor.locator(".doc-img img")
        expect(image).to_have_count(1)
        assert image.evaluate("async e=>{await e.decode();return e.naturalWidth===1}")
        video_button=loc("#noteVideoBtn")
        if not video_button.is_visible():
            loc("#nfMoreTools").click()
        video_button.click()
        figure=editor.locator("figure.doc-video")
        expect(figure).to_have_attribute("data-video-id", VID)
        assert not media_requests, media_requests
        if host is not None:
            assert asset_file.read_bytes()==WEBM and fixture is not None
            fixture.unlink()   # Playback and reopen must not depend on the chosen original.

        # A missing clip can be retried without modifying the note.
        figure.get_by_role("button",name="Смотреть",exact=True).click()
        retry=figure.get_by_role("button",name="Повторить",exact=True)
        expect(retry).to_be_visible()
        expect(figure).to_have_attribute("data-video-id", VID)
        expect(editor).to_contain_text(CAPTION)
        expect(image).to_have_count(1)
        media_available=True
        retry.click()
        player=figure.locator("video")
        expect(player).to_have_attribute("src","./note-media/"+VID)
        assert player.evaluate("""async el => {
            if(el.readyState<1)await Promise.race([
              new Promise(resolve=>el.addEventListener('loadedmetadata',resolve,{once:true})),
              new Promise(resolve=>setTimeout(resolve,3000))]);
            return el.readyState>=1 && el.videoWidth===32 && el.videoHeight===32 && el.controls;
        }""")
        assert set(media_requests)=={MEDIA}
        loc("#nfBack").click()
        saved()
        inserted = next(n for n in snapshot()["boards"][0]["notes"] if n["id"]!="legacy")
        markup = inserted["html"]
        assert VID in markup and CAPTION in markup and "data:image/" in markup, markup
        assert "<video" not in markup and "note-media/" not in markup and "fns-video-actions" not in markup, markup
        card=loc(f'#board .note[data-id="{inserted["id"]}"]')
        expect(card.locator(".fns-video-badge")).to_be_visible()
        expect(card.locator("img")).to_have_count(1)

        page.reload()
        page.wait_for_function("() => started")
        enter_board()
        expect(card).to_contain_text(CAPTION)
        open_tray(page)
        loc("#navNotes").click()
        loc(f'.fns-note-preview[data-note-id="{inserted["id"]}"]').click()
        expect(figure).to_have_attribute("data-video-id",VID)
        expect(editor).to_contain_text(CAPTION)
        expect(image).to_have_count(1)
        figure.get_by_role("button",name="Убрать видео",exact=True).click()
        expect(figure).to_have_count(0)
        expect(image).to_have_count(1)
        loc("#nfBack").click()
        saved()
        final = next(n for n in snapshot()["boards"][0]["notes"] if n["id"]==inserted["id"])
        assert VID not in final["html"] and CAPTION in final["html"] and "data:image/" in final["html"], final
        assert recorded.count("pick_note_video")==1, recorded
        legacy_gates()
        assert not failures and not rejected, (failures, rejected)
    finally:
        ctx.close()


if __name__ == "__main__":
    root=Path(__file__).resolve().parents[2]
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html",nargs="?",type=Path,default=root/"assets/index.html")
    parser.add_argument("--ipc",type=Path)
    args=parser.parse_args()
    source=args.html.read_text("utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
            for platform in ("windows","linux"):
                if args.ipc:
                    with TemporaryDirectory(prefix="fns-note-video-") as tmp:
                        root=Path(tmp)
                        profile=root/"profile"
                        profile.mkdir()
                        fixture=root/"test.webm"
                        fixture.write_bytes(WEBM)
                        with patch.dict(os.environ,{"FNS_TEST_NOTE_VIDEO":str(fixture)}):
                            host=RustHost(args.ipc,profile,platform)
                        try:
                            exercise(browser,source,platform,host,fixture)
                        finally:
                            host.close()
                else:
                    exercise(browser,source,platform)
                print(f"PASS: {platform} Notes navigation, picture and actual WebM decode, retry, reload, removal, disabled legacy screens")
