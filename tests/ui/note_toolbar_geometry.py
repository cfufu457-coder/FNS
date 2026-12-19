"""Regression: labeled desktop note controls must fit their *entire* click target.

CHROMIUM=/path/to/chrome python3 tests/ui/note_toolbar_geometry.py [assets/index.html]
Uses the bundled renderer, public board/notes actions and a cancelled mock file picker.
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from studio import mount


def exercise(browser, html, platform, touch, lang):
    page, errors, requests = mount(browser, (1280, 800), platform, html, touch=touch)
    try:
        # Keep the entire test inside the note workflow exposed in the shipped app.
        # setLang is the same command invoked by the language selector.
        page.evaluate("l=>setLang(l)", lang)
        page.locator(".bopen").first.click()
        page.locator("#add").click()
        expect(page.locator("#nfEditor")).to_be_editable()
        btn = page.locator("#noteVideoBtn")
        label = "Добавить видео" if lang == "ru" else "Add video"
        expect(btn).to_have_accessible_name(label)
        expect(btn).to_have_text(label)
        for width in (1280, 1015, 800, 480, 360):
            page.set_viewport_size(dict(width=width, height=800))
            expect(btn).to_be_visible()
            # A long label can overflow equally from both sides of a fixed-width
            # flex button. scrollWidth alone does not detect the left overflow.
            info = btn.evaluate("""e=>{
                const r=e.getBoundingClientRect(),range=document.createRange();
                range.selectNodeContents(e);
                const t=range.getBoundingClientRect(),s=getComputedStyle(e,'::before');
                const iconLeft=t.left-parseFloat(s.width)-parseFloat(s.marginInlineEnd);
                const others=[...e.parentElement.querySelectorAll('button:not([hidden])')]
                    .filter(b=>b!==e).map(b=>b.getBoundingClientRect());
                const hit=(x,y)=>document.elementFromPoint(x,y)?.closest('button')===e;
                const middle=r.top+r.height/2;
                return {width:r.width,height:r.height, rect:[r.left,r.right],
                    text:[t.left,t.right], iconLeft, overlap:others.some(o=>
                        o.right>r.left+.5 && r.right>o.left+.5 &&
                        o.bottom>r.top+.5 && r.bottom>o.top+.5),
                    hitLeft:hit(iconLeft+2,middle),hitRight:hit(t.right-1,middle)};
            }""")
            assert info["iconLeft"] >= info["rect"][0]+1 and info["text"][1] <= info["rect"][1]-1, (width,info)
            assert not info["overlap"] and info["hitLeft"] and info["hitRight"], (width,info)
            assert info["height"] >= (44 if touch else 38), (width,info)
        # Last character is clickable, not the next tool or the board.
        box=btn.bounding_box()
        btn.click(position=dict(x=int(info["text"][1]-box["x"])-1, y=box["height"]/2))
        page.wait_for_function("() => qaRequests.filter(m=>m.cmd==='pick_note_video').length===1")
        expect(page.locator("#nfToolOverflow")).to_be_hidden()
        assert not errors and not requests,(errors, requests)
    finally:
        page.context.close()


if __name__ == "__main__":
    html = Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[2]/"assets/index.html").read_text("utf-8")
    with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("CHROMIUM")) as browser:
        for host, touch, lang in (("windows",False,"ru"),("linux",False,"en"),("windows",True,"ru")):
            exercise(browser, html, host, touch, lang)
            print(f"PASS: {host}, touch={touch}, {lang}, 360–1280px")
