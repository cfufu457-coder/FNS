"""Exercise visible board-map links, pin hit testing and reusable thread geometry."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from studio import mount
from touch_edges import coords


def run(browser, host, dims, html):
    p, errors, blocked = mount(browser, dims, host, html)
    p.set_default_timeout(10000)
    get = p.locator
    try:
        def tap(el):
            if host == "android":
                el.tap()
            else:
                p.mouse.click(*coords(el))

        if host == "android":
            p.evaluate("db.boards.forEach((v,i)=>{v.x=28;v.y=20+i*210});renderHub()")
            tap(get("#fmView"))
            tap(get("#fmLink"))
        else:
            tap(get("#linkBoards"))
        assert p.evaluate("hubLinkMode && hub.classList.contains('fm-map')")
        cards = get(".bcard .bopen")
        for count in (0, 1):
            tap(cards.first)
            tap(cards.last)
            expect(get("#hubLines line")).to_have_count(count)
            assert p.evaluate("db.boardLinks.length") == count
        p.evaluate("""()=>{
          const b=db.boards[0];
          b.notes.forEach((n,i)=>{n.x=8000;n.y=8000+i*210;});
          b.notes[0].marks=[{id:'m1',fx:.4, fy:.5,c:'#eeeeff'}];
          enterBoard(b);centerOn(8125,8170,1);linkBtn.click();
          window.firstNote=board.querySelector('.note');
        }""")
        # A pin normally opens the color picker. In link mode it belongs to its card.
        for count in (0, 1):
            x, y = coords(get(".mark").first)
            (p.touchscreen.tap if host == "android" else p.mouse.click)(x, y)
            assert p.evaluate("linkFrom==='n1' && !cpick.classList.contains('show')")
            tap(get(".note").last)
            expect(get("#lines line")).to_have_count(count)
            assert p.evaluate("!linkFrom && firstNote.isConnected && !focusNote")
        p.evaluate("""()=>{
          const line=svg.firstElementChild;
          const [a,b]=state.notes,els=board.querySelectorAll('.note');
          a.x+=34;b.y+=42;
          els[0].style.left=a.x+'px';els[1].style.top=b.y+'px';
          drawLinks();
          if(line!==svg.firstElementChild)throw Error('move replaced link');
          function check(x,y){
            const [ln,start,end]=svg.children;
            if(+ln.getAttribute('x1')!==x || +start.getAttribute('cx')!==x ||
               +ln.getAttribute('y2')!==y || +end.getAttribute('cy')!==y) throw Error('stale endpoint');
          }
          check(a.x+els[0].offsetWidth/2,b.y+16);
          state.links[0].reverse();drawLinks();
          check(b.x+els[1].offsetWidth/2,a.y+16);
          searchInput.value='ПАЛИТРА';applySearch();
          if(!els[0].classList.contains('dim')||!els[1].classList.contains('found'))throw Error('search');
          searchInput.value='';applySearch();
          if(board.querySelector('.note.dim,.note.found'))throw Error('stale search');
          svg.firstElementChild.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
          if(state.links.length||svg.childElementCount)throw Error('stale unlink handler');
        }""")
        p.evaluate("flushDb()")
        assert p.evaluate("qaWorkspace.boards[0].links") == []
        assert p.evaluate("qaWorkspace.boardLinks") == [["b1", "b2"]]
        assert not errors and not blocked, (errors, blocked)
        print("PASS", host, dims, "map and pin links, endpoints, search, unlink and save")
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
