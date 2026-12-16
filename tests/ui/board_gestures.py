"""An interrupted move must not persist a half-dragged card, note or pin."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from studio import mount
from touch_edges import coords, touch


def run(browser, host, dims, html):
    p, errors, blocked = mount(browser, dims, host, html)
    p.set_default_timeout(10000)
    dev = p.context.new_cdp_session(p) if host == "android" else None
    get = p.locator
    try:
        def tap(target, x=None, y=None):
            if x is None:
                if dev:
                    return target.tap()
                x, y = coords(target)
            (p.touchscreen.tap if dev else p.mouse.click)(x, y)

        def drag(target, key, *, cancel=False, long=False, delta=(-40, 24), preview=None):
            model = "db.boards[0]" + key
            before = p.evaluate(model)
            x, y = coords(target)
            dx, dy = delta
            if dev:
                touch(dev, "touchStart", (x, y))
                if long:
                    p.wait_for_timeout(330)
                touch(dev, "touchMove", (x+dx, y+dy))
                p.wait_for_timeout(60)
            else:
                p.mouse.move(x, y)
                p.mouse.down()
                p.mouse.move(x+dx, y+dy)
            # Verify actual preview movement before forcing an unrelated autosave.
            p.wait_for_function(
                """({el,x,dx}) => {
                  const r=el.getBoundingClientRect();
                  return Math.abs(r.x + r.width/2 - x - dx) < 3;
                }""", arg={"el": target.element_handle(), "x": x, "dx": dx}, polling=20)
            if preview:
                p.wait_for_function(preview)
            p.evaluate("persistDb();flushDb()")
            assert p.evaluate("qaWorkspace.boards[0]" + key) == before, key
            if dev:
                if cancel == "pause":
                    p.evaluate("window.__fnsEvent('suspend')")
                    touch(dev, "touchEnd")
                else:
                    touch(dev, "touchCancel" if cancel else "touchEnd")
            else:
                if cancel:
                    p.evaluate("window.dispatchEvent(new Event('blur'))")
                p.mouse.up()
            p.wait_for_function("() => !drag", polling=20)
            after = p.evaluate(model)
            assert (after == before) == bool(cancel), (key, before, after, cancel)
            assert abs(coords(target)[0] - x - (0 if cancel else dx)) < 3, (key, coords(target), x, dx, cancel)
            p.evaluate("flushDb()")
            assert p.evaluate("qaWorkspace.boards[0]" + key) == after, key

        if dev:
            p.evaluate("enterBoard(db.boards[0])")
            cx, cy = coords(get(".phoneOptions").first)
            p.evaluate("goHome()")
        tap(get("#fmView" if dev else "#atlasMap"))
        if not dev:
            p.wait_for_function("()=>hub.classList.contains('fm-map')", polling=20)
        card = get(".bcard .bopen").first
        for cancel in (True, False):
            drag(card, ".x", cancel=cancel, long=True)
            assert p.evaluate("state.id===null && db.boardLinks.length===1")
        if dev:
            # One tap must not leak into an underlying button on the next screen.
            x, y = coords(card)
            p.evaluate("""([dx,dy])=>{
              db.boards[0].x+=dx;db.boards[0].y+=dy;renderHub();
            }""", [cx-x,cy-y])
            p.wait_for_timeout(200)
        tap(card)
        expect(get("#hub")).to_be_hidden()
        if dev:
            expect(get("#phoneNoteSheet")).to_be_hidden()
        note = get(".note").first
        grip = note.locator(".head" if dev else ".stamp")
        for cancel in ((True, "pause", False) if dev else (True, False)):
            drag(grip, ".notes[0].x", cancel=cancel, preview="""() => {
              const n=board.querySelector('.note');
              return +svg.querySelector('line').getAttribute('x1')===parseFloat(n.style.left)+n.offsetWidth/2;
            }""")
        # Use generous headroom for the resize grip, including on narrow screens.
        p.evaluate("goFirst()")
        for cancel in (True, False):
            drag(note.locator(".rs"), ".notes[0].w", cancel=cancel, delta=(-20, 50))
        if dev:
            # Avoid a synthetic second tap over exactly the previous map-card target.
            p.evaluate("panY+=60;applyView()")
            p.wait_for_timeout(150)
            tap(note.locator(".phoneOptions"))
            expect(get("#phoneNoteSheet")).to_be_visible()
            tap(get("#phoneNoteSheet").get_by_role("button", name="Метки", exact=True))
        else:
            tap(note.locator("[data-nf-pins]"))
        editor = note.locator(".editor")
        x, y = coords(editor)
        tap(editor, x-45, y)
        tap(editor, x+45, y)
        pins = note.locator(".mark")
        expect(pins).to_have_count(2)
        tap(pins.first)
        tap(pins.last)
        expect(note.locator(".mlines line")).to_have_count(1)
        for cancel in (True, False):
            drag(pins.first, ".notes[0].marks[0].fx", cancel=cancel, delta=(24, 12))
            assert p.evaluate("state.notes[0].markLinks.length===1")
        if dev:
            # Android may pause the WebView before sending pointercancel.
            p.evaluate("exitPinMode()")
            touch(dev, "touchStart", coords(pins.first))
            p.evaluate("window.__fnsEvent('suspend')")
            p.wait_for_timeout(650)  # Hold-to-delete timer is 600 ms.
            touch(dev, "touchCancel")
            expect(pins).to_have_count(2)
            tap(get("[data-sketch=tool]"))
            tap(get("[data-sketch=pen]"))
            touch(dev, "touchStart", (80, 310))
            touch(dev, "touchMove", (145, 340))
            expect(get("#fnsSketchLayer path")).to_have_count(1)
            p.evaluate("window.__fnsEvent('suspend')")
            touch(dev, "touchEnd")
            expect(get("#fnsSketchLayer path")).to_have_count(0)
            assert p.evaluate("!fnsSketch.current().length")
        assert p.evaluate("qaWorkspace.boards[0].links") == [["n1", "n2"]]
        assert p.evaluate("qaWorkspace.boardLinks") == [["b1", "b2"]]
        assert not errors and not blocked, (errors, blocked)
        print("PASS", host, dims, "map card, note, resize and pin: cancel, commit, concurrent save and links")
    finally:
        p.context.close()


if __name__ == "__main__":
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_text("utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--disable-gpu"]) as b:
            run(b, "android", (390, 844), html)
            run(b, "windows", (1280, 820), html)
        if os.getenv("WEBKIT"):
            with pw.webkit.launch(executable_path=os.environ["WEBKIT"]) as b:
                run(b, "linux", (1280, 820), html)
