"""Drawing presets, stylus input, shape fill and visible layers on real renderer."""
from pathlib import Path
import json
import os

from playwright.sync_api import expect, sync_playwright
from studio import mount


def run(browser, html):
    page, errors, blocked = mount(browser, (1100, 770), "windows", html)
    try:
        v=page.locator
        page.evaluate("enterBoard(db.boards[0])")
        v("[data-sketch=tool]").click()
        v("[data-sketch=brush]").click()
        preset={"format":"fns.brush","version":1,"brush":"marker","width":22,
                "opacity":35,"stabilizer":40,"pressure":True}
        file=v("#fnsSketchBrushFile")
        file.set_input_files({"name":"test.fns-brush","mimeType":"application/json","buffer":json.dumps(preset).encode()})
        expect(v("#fnsSketchWidth")).to_have_value("22")
        expect(v("#fnsSketchOpacity")).to_have_value("35")
        expect(v("#fnsSketchPressure")).to_be_checked()
        v("#fnsSketchBrushName").fill("Тушь крафт")
        v("#fnsSketchTip").select_option("square")
        v("#fnsSketchBrushExport").click()
        page.wait_for_function("""()=>qaRequests.some(q=>q.cmd==='export'&&q.data.format==='fns-brush')""")
        out=page.evaluate("qaRequests.find(q=>q.cmd==='export'&&q.data.format==='fns-brush').data")
        assert out["name"]=="Тушь крафт" and out["content"]["tip"]=="square"
        assert out["content"]["width"]==22 and "color" not in out["content"]
        file.set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b'{"uri":"https://invalid.invalid/"}'})
        expect(v(".sketch-status")).to_contain_text("Нужен файл")
        expect(v("#fnsSketchWidth")).to_have_value("22")
        v("#fnsSketchFill").check()
        v("[data-sketch=layers]").click()
        expect(v("#fnsSketchBrushSettings")).to_be_hidden()
        v("#fnsSketchLayerAdd").click()
        v("#fnsSketchLayerName").fill("Тушь")
        v("#fnsSketchLayerName").press("Tab")
        assert page.evaluate("fnsSketch.currentLayers().map(x=>x.name)") == ["Основа","Тушь"]
        v("[data-sketch=layers]").click()
        v("[data-sketch=pen]").click()
        page.evaluate("""() => {
          const e=document.getElementById('wrap'),r=e.getBoundingClientRect();
          for(const [type,dx,dy,pressure] of [['pointerdown',180,260,.20],
            ['pointermove',214,247,.35],['pointermove',259,222,.95],['pointerup',290,230,0]]){
            e.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',
              pointerId:23,clientX:r.left+dx,clientY:r.top+dy,pressure,button:0,buttons:type==='pointerup'?0:1}));
          }
        }""")
        stroke=page.evaluate("fnsSketch.current()[0]")
        assert stroke["layer"]==1 and stroke["brush"]=="marker" and stroke["opacity"]==35 and stroke["tip"]=="square", stroke
        assert stroke["pressure"]==[20,35,95,95] and len(stroke["pressure"])==len(stroke["points"]), stroke
        expect(v("#fnsSketchLayer g g path")).to_have_count(1)
        v("[data-sketch=layers]").click()
        v("#fnsSketchLayerVisibility").click()
        expect(v("#fnsSketchLayer g g[display=none]")).to_have_count(1)
        assert page.evaluate("fnsSketch.visibleSketch(db.boards[0]).length")==0
        v("#fnsSketchLayerSelect").select_option("0")
        v("[data-sketch=layers]").click()
        v("[data-sketch=rect]").click()
        wrap=v("#wrap").bounding_box()
        page.mouse.move(301,wrap["y"]+273);page.mouse.down()
        page.mouse.move(415,wrap["y"]+353);page.mouse.up()
        assert page.evaluate("fnsSketch.current().at(-1).fill") is True
        expect(v("#fnsSketchLayer rect").first).not_to_have_attribute("fill","none")
        v("[data-sketch=layers]").click()
        v("#fnsSketchLayerSelect").select_option("1")
        v("#fnsSketchLayerVisibility").click()
        v("#fnsSketchLayerDown").click()
        assert page.evaluate("fnsSketch.currentLayers().map(x=>x.id)")==[1,0]
        page.evaluate("flushDb()")
        snap=page.evaluate("qaWorkspace")
        assert snap["boards"][0]["sketch"][0]["pressure"]==[20,35,95,95]
        assert snap["boards"][0]["sketchLayers"][0]["name"]=="Тушь"
        page.evaluate("enterBoard(db.boards[1]);enterBoard(db.boards[0])")
        assert page.evaluate("fnsSketch.current().length")==2
        assert not errors and not blocked,(errors,blocked)
        print("PASS: strict local brush files, pressure curve, fill, rename/hide/reorder layers, saved drawing and re-open")
    finally:
        page.context.close()


if __name__=="__main__":
    html=(Path(__file__).resolve().parents[2]/"assets/index.html").read_text()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        try:
            run(browser,html)
        finally:
            browser.close()
