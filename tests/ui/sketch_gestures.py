"""Drawing gestures on real browser event paths, with no native user data.
Run with CHROMIUM or installed Playwright Chromium; optional WEBKIT=pw_run.sh.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from studio import mount
from touch_edges import touch


def run(browser, host, dims, html):
    p, errors, blocked = mount(browser, dims, host, html)
    p.set_default_timeout(10000)
    dev = p.context.new_cdp_session(p) if host == "android" else None
    get = p.locator
    try:
        # Put a blank area near the world origin within easy reach, away from
        # the toolbar, sidebar, note previews and zoom buttons.
        p.evaluate("enterBoard(db.boards[0])")
        box = get("#wrap").bounding_box()
        x = round(box["x"] + (box["width"] - 200)/2)
        y = round(box["y"] + box["height"] * .52)
        p.evaluate("""([x,y])=>{
          const r=wrap.getBoundingClientRect();
          panX=x-r.left;panY=y-r.top;zoom=1;applyView();
        }""", [x, y])

        def hit(tool):
            item = get(f'[data-sketch="{tool}"]')
            if dev:
                item.tap()
            else:
                r = item.bounding_box()
                p.mouse.click(r["x"]+r["width"]/2, r["y"]+r["height"]/2)

        def start(a, b):
            if dev:
                touch(dev, "touchStart", (x+a, y+b))
            else:
                p.mouse.move(x+a, y+b)
                p.mouse.down()

        def move(a, b):
            if dev:
                touch(dev, "touchMove", (x+a, y+b))
            else:
                p.mouse.move(x+a, y+b)

        def end():
            if dev:
                touch(dev, "touchEnd")
            else:
                p.mouse.up()

        def draw(a, b, c, d):
            start(a, b)
            move(c, d)
            end()

        def strokes():
            return p.evaluate("fnsSketch.current().map(s=>s.points)")

        line = [[20, 50], [120, 50]]
        hit("tool")
        hit("line")
        draw(20, 50, 120, 50)
        draw(20, 50, 120, 50)
        assert strokes() == [line, line], strokes()
        hit("erase")
        start(60, 50)
        end()
        assert strokes() == [line], "A tap must erase only the upper of two stacked lines"
        hit("undo")
        assert strokes() == [line, line]
        draw(70, 5, 70, 110)
        assert strokes() == [], "Even one sparse move across the lines must erase both"
        hit("undo")
        assert strokes() == [line, line]
        hit("select")
        p.evaluate("window.untouched = document.querySelector('#fnsSketchLayer g > *')")
        start(120, 50)
        move(-18, 50)
        assert p.evaluate("untouched.isConnected"), "Dragging replaced unrelated SVG nodes"
        assert strokes() == [line, line], "Preview mutated committed drawings"
        end()
        moved = [[0, 50], [100, 50]]
        assert strokes() == [line, moved], strokes()
        hit("undo")
        assert strokes() == [line, line]
        hit("redo")
        assert strokes() == [line, moved]
        hit("erase")
        start(20, 50)
        move(75, 50)
        if dev:
            touch(dev, "touchCancel")
        else:
            p.evaluate("window.dispatchEvent(new Event('blur'))")
            end()
        assert strokes() == [line, moved]
        expect(get("#fnsSketchLayer line")).to_have_count(2)
        hit("pen")
        if dev:
            # Touching with a second finger converts an ink preview to navigation.
            start(65, 75)
            touch(dev, "touchStart", (x+65, y+75), (x+130, y+75))
            touch(dev, "touchMove", (x+30, y+75), (x+165, y+75))
            end()
            assert p.evaluate("zoom") > 1.8
            assert strokes() == [line, moved]
            expect(get("#fnsSketchLayer path")).to_have_count(0)
            draw(60, 55, 80, 85)
            assert len(strokes()) == 3
            hit("undo")
        else:
            # Undo during a live stroke must not be overwritten on mouseup.
            start(10, 70)
            move(110, 150)
            p.keyboard.press("Control+z")
            end()
            assert strokes() == [line, line]
            p.keyboard.press("Control+Shift+z")
            assert strokes() == [line, moved]
            p.keyboard.press("v")
            draw(100, 50, 100, 90)
            p.keyboard.press("Delete")
            assert strokes() == [line]
            p.keyboard.press("Control+z")
            p.keyboard.press("Control+z")
            assert strokes() == [line, moved]
            p.keyboard.press("p")
        p.evaluate("linkBtn.click()")
        assert p.evaluate("linkMode && wrap.dataset.sketchMode === 'hand'")
        p.evaluate("linkFrom=state.notes[0].id;board.querySelector('.note').classList.add('selected')")
        hit("line")
        assert p.evaluate("!linkMode && linkFrom===null && !board.querySelector('.note.selected')")
        p.evaluate("flushDb()")
        assert p.evaluate("qaWorkspace.boards[0].sketch.map(s=>s.points)") == [line, moved]
        assert p.evaluate("qaWorkspace.boards[0].links") == [["n1", "n2"]]
        assert p.evaluate("qaWorkspace.boardLinks") == [["b1", "b2"]]
        assert not errors and not blocked, (errors, blocked)
        print("PASS", host, dims, "stacked erase, sparse swipes, rigid drag, cancellation, history, links")
    finally:
        p.context.close()


if __name__ == "__main__":
    html = (Path(__file__).resolve().parents[2] / "assets/index.html").read_text("utf-8")
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--disable-gpu"]) as b:
            run(b, "windows", (1280, 820), html)
            run(b, "android", (390, 844), html)
        if os.getenv("WEBKIT"):
            with pw.webkit.launch(executable_path=os.environ["WEBKIT"]) as b:
                run(b, "linux", (1280, 820), html)

