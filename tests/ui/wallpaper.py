"""Exact renderer: offline Windows mock, local picker, playback and persistence.

CHROMIUM=/usr/bin/chromium python3 tests/ui/wallpaper.py
Requires ffmpeg for small generated, no-rights-review test fixtures.
"""
from pathlib import Path
import os
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright
from glass import HOME, PNG, open_page


def fixtures(path):
    (path / "solid.png").write_bytes(PNG)
    for name, codec in (("animated.gif", "gif"), ("clip.webm", "libvpx"), ("clip.mp4", "libx264")):
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=128x72:rate=8:duration=1.5", "-threads", "1",
                        "-c:v", codec, str(path / name)], check=True)
    (path / "bad.mp4").write_bytes(b"<script>alert('not a video')</script>")


def settings(page):
    # The desktop settings trigger may live in the edge tray.
    for id_ in ("themeBtnHub", "atlasRailSettings", "navSettings"):
        node = page.locator("#" + id_)
        if node.count() and node.is_visible():
            node.click()
            break
    else:
        page.locator("#navToggle").click()
        page.locator("#navSettings").click()
    expect(page.locator("#fnsWallpaperChoose")).to_be_enabled()


def run(browser, files):
    page, errors = open_page(browser, "windows", 1000)
    requests=[]
    page.on("request", lambda r: requests.append(r.url))
    html=page.locator("html")
    backdrop=page.locator("#fnsWallpaperLayer")
    pick=page.locator("#fnsWallpaperFile")
    status=page.locator("#fnsWallpaperStatus")
    settings(page)
    expect(page.locator("#secBg,#sw1,#sw2,#sw3,#swThread,#themeReset")).to_have_count(0)
    pick.set_input_files(files / "solid.png")
    expect(status).to_have_text("Фон сохранён.")
    expect(html).to_have_attribute("data-fns-wallpaper", "")
    expect(backdrop.locator("img")).to_be_visible()
    page.reload()
    expect(backdrop.locator("img")).to_be_visible()
    settings(page)
    pick.set_input_files(files / "bad.mp4")
    expect(status).to_contain_text("не поддерживается")
    expect(backdrop.locator("img")).to_be_visible()
    for fixture in ("animated.gif", "clip.webm", "clip.mp4"):
        pick.set_input_files(files / fixture)
        expect(status).to_have_text("Фон сохранён.")
        if fixture.endswith(".gif"):
            expect(backdrop.locator("img")).to_be_visible()
        else:
            expect(backdrop.locator("video")).to_be_visible()
            assert backdrop.locator("video").evaluate("""v=>new Promise(resolve=>{
              if(v.currentTime>.1){resolve(true);return;}
              const timer=setTimeout(()=>resolve(false),4000);
              v.addEventListener('timeupdate',()=>{clearTimeout(timer);resolve(v.currentTime>0);},{once:true});
            })"""), fixture
            assert backdrop.locator("video").evaluate("v=>v.muted&&v.loop&&v.playsInline")
        page.emulate_media(reduced_motion="reduce")
        expect(backdrop).to_be_hidden()
        page.emulate_media(reduced_motion="no-preference")
        expect(backdrop).to_be_visible()
    page.reload()
    expect(backdrop.locator("video")).to_be_visible()
    settings(page)
    page.locator("#fnsWallpaperClear").click()
    expect(status).to_have_text("Фон убран.")
    page.reload()
    settings(page)
    expect(page.locator("#fnsWallpaperClear")).to_be_disabled()
    expect(backdrop).to_be_hidden()
    # A formerly decodable background may stop working after a codec
    # changes. The saved item must still be removable from Settings.
    page.evaluate("""()=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('fns-wallpaper-local',1);
      req.onerror=reject;
      req.onsuccess=()=>{
        const tx=req.result.transaction('local','readwrite');
        tx.objectStore('local').put(new Blob(['not a saved picture anymore']),'active');
        tx.oncomplete=()=>{req.result.close();resolve();};tx.onerror=reject;
      };
    })""")
    page.reload()
    settings(page)
    expect(status).to_contain_text("не поддерживается")
    expect(page.locator("#fnsWallpaperClear")).to_be_enabled()
    page.locator("#fnsWallpaperClear").click()
    expect(status).to_have_text("Фон убран.")
    assert not errors, errors
    assert all(url == HOME or url.startswith("blob:") for url in requests), requests
    print("PASS: PNG/GIF/WebM/MP4 offline, retained over reload, reject keeps previous, reduced motion, remove, no external traffic")
    page.context.close()


if __name__=="__main__":
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        fixtures(Path(tmp))
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"),args=["--no-sandbox"])
        try:
            run(browser, Path(tmp))
        finally:
            browser.close()
