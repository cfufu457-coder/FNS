"""Enhanced slide portability through bundled Chromium UI and true Rust IPC."""
import argparse
import base64
import copy
import io
import json
import os
from pathlib import Path
import tempfile

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from card_color import PROFILE, board, connect, stored
from cross_device import Device, open_device
from note_transfer import NOTE, imported, pick
from smoke import APP

ROOT = Path(__file__).resolve().parents[2]
URI = "data:image/jpeg;base64,"


def progressive():
    buf = io.BytesIO()
    Image.new("RGB", (43, 19), (100, 145, 165)).save(buf, "JPEG", progressive=True)
    return URI + base64.b64encode(buf.getvalue()).decode()


def photo(page, width=960, height=8):
    return page.evaluate("""([width,height]) => {
        const c = document.createElement('canvas');
        c.width=width;c.height=height;
        const x=c.getContext('2d');x.fillStyle='#fe726e';x.fillRect(0,0,width,height);
        return c.toDataURL('image/jpeg',.78);
    }""", [width, height])


def note_payload(uri, version=2):
    raw = copy.deepcopy(NOTE)
    raw["version"] = version
    raw["note"].update(editorMode="presentation", slides=[
        {"title":"Презентация 👋","body":"<literal text>","layout":"image-left","background":"#0a1bc2","image":uri},
        {"title":"Date","body":"Hidden copy remains","layout":"title"},
        {"title":"Legacy","body":"No newer fields"},
    ])
    return raw


def reject_version_or_media(page, raw):
    before = page.evaluate("JSON.stringify(db)")
    rejected = page.evaluate("""async raw => {
        try {
            await importBoards(new File([JSON.stringify(raw)],'slides.fns.json'));
        } catch { return true; }
        return false;
    }""", raw)
    assert rejected and page.evaluate("JSON.stringify(db)") == before


def browser_only(browser, html):
    context,page,errors = connect(browser, html)
    requests = []
    page.on("request", lambda r: requests.append(r.url))
    try:
        for uri, width, height in [(photo(page), 960, 8), (progressive(), 43, 19)]:
            assert page.evaluate("""async ([src,w,h]) => {
                const slides = window.fnsClean.slides([{title:'x',body:'y',image:src}]);
                const img = new Image();img.src = slides[0].image;await img.decode();
                return img.naturalWidth===w && img.naturalHeight===h;
            }""", [uri, width, height])
        broken = [
            {"layout":"image-top"},{"layout":None},{"background":"#F9B131"},
            {"background":"#f9b131\n"},{"background":"url(https://offline.invalid/)"},
            {"image":"https://offline.invalid/photo.jpg"},{"image":"data:image/svg+xml;base64,PHN2Zz4="},
            {"image":photo(page,961)},{"image":photo(page,8,961)},{"image":photo(page)+"\n"},
            {"image":URI+"A"*200_000},{"future":True},
        ]
        assert page.evaluate("""bad => bad.every(extra => {
            try {window.fnsClean.slides([{title:'',body:'',...extra}]);return false;}
            catch {return true;}
        })""", broken)
        uri = photo(page)
        raw = note_payload(uri)
        board(page)
        pick(page, "styled.fns-note.json", json.dumps(raw).encode())
        first = imported(page, 3)
        assert first["slides"] == raw["note"]["slides"] and first["html"] == raw["note"]["html"]
        pick(page, "downgraded.fns-note.json", json.dumps(note_payload(uri, 1)).encode())
        expect(page.locator("#fnsNoteTransferStatus")).to_contain_text("Нужен файл")
        assert page.evaluate("state.notes.length") == 3
        page.reload();page.wait_for_function("() => started")
        board(page)
        assert page.evaluate("state.notes.at(-1).slides") == first["slides"]
        assert all(url == APP or url.startswith(("data:","blob:")) for url in requests), requests
        assert not errors, errors
    finally:
        context.close()
    print("PASS preview: canvas/primitives and progressive JPEG, nonnetworked validation, single note v2 and reload")


def native_roundtrip(browser, html, exe):
    with tempfile.TemporaryDirectory(prefix="fns-slides-source-") as source, tempfile.TemporaryDirectory(prefix="fns-slides-target-") as dest:
        left, right = Device(exe,source,"windows"), Device(exe,dest,"windows")
        p = q = None
        try:
            left.seed(PROFILE); right.seed(PROFILE)
            p, failures = open_device(browser,html,left)
            q, other = open_device(browser,html,right)
            board(p)
            raw = note_payload(progressive())
            expected = raw["note"]["slides"]
            pick(p,"photo.fns-note.json",json.dumps(raw).encode())
            item = imported(p,3)
            assert item["slides"] == expected

            p.locator('.note[data-id="'+item["id"]+'"] .editor').click()
            p.locator("#fnsNoteTransferExport").click()
            expect(p.locator("#fnsNoteTransferExport")).to_be_enabled()
            unit = json.loads((left.root/"export.fns-note.json").read_bytes())
            assert unit["version"] == 2 and unit["note"]["slides"] == expected
            p.locator("#nfBack").click()
            p.evaluate("exportBoard()")
            board_export = json.loads((left.root/"export.fns.json").read_bytes())
            assert board_export["version"] == 4 and board_export["board"]["notes"][-1]["slides"] == expected
            p.evaluate("exportWorkspace()")
            workspace = json.loads((left.root/"export.fns-backup.json").read_bytes())
            assert workspace["version"] == 5 and workspace["boards"][0]["notes"][-1]["slides"] == expected

            # Failure leaves existing workspace undisturbed, including the live
            # graph, then the native deserialize/import/merge path succeeds.
            previous = (right.root/"workspace.json").read_bytes()
            reject_version_or_media(q, dict(board_export,version=3))
            reject_version_or_media(q, dict(workspace,version=4))
            invalid = copy.deepcopy(workspace)
            invalid["boards"][0]["notes"][-1]["slides"][0]["image"] = "https://offline.invalid/photo.jpg"
            reject_version_or_media(q, invalid)
            assert (right.root/"workspace.json").read_bytes() == previous
            for index,value in enumerate([board_export,workspace],start=2):
                q.evaluate("""raw=>importBoards(new File([JSON.stringify(raw)], 'photo.fns.json'))""",value)
                stored(q)
                restored = right.snapshot()
                assert restored["boards"][index]["notes"][-1]["slides"] == expected
            q.reload();q.wait_for_function("() => started")
            assert q.evaluate("[2,3].map(i=>db.boards[i].notes.at(-1).slides)") == [expected,expected]
            assert not failures and not other,(failures,other)
        finally:
            if p: p.context.close()
            if q: q.context.close()
            left.close();right.close()
    print("PASS real Rust IPC: v2 note/v4 board/v5 workspace bytes, blocked downgrade/corrupt media, non-destructive restore/reopen")


if __name__ == "__main__":
    opt=argparse.ArgumentParser()
    opt.add_argument("--ipc",type=Path)
    args=opt.parse_args()
    html=(ROOT/"assets/index.html").read_text("utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get("CHROMIUM")) as browser:
            browser_only(browser,html)
            if args.ipc:
                native_roundtrip(browser,html,args.ipc)
