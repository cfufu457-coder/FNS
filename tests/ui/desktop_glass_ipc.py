"""Desktop glass on the real Rust JSON IPC, save, restore and close paths.

cargo build --locked --example ipc_smoke
python tests/ui/desktop_glass_ipc.py --host target/debug/examples/ipc_smoke
Use CHROMIUM=/.../chrome or WEBKIT=/.../pw_run.sh for custom browser paths.
Only compositor availability and WebView transport are simulated. No OS
window is opened, no real workspace is accessed and all requests are offline.
"""
import argparse
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from playwright.sync_api import sync_playwright, expect
from atlas_ui import open_settings
from smoke import APP, RustHost, route_offline


class GlassHost(RustHost):
    def __init__(self, path, tmp, kind, supported):
        with patch.dict(os.environ, {"FNS_TEST_COMPOSITED": "1" if supported else "0"}):
            super().__init__(path, tmp, kind)
        self.requests = []
        self.opacity = []
        self.supported = supported

    def send(self, raw):
        request = json.loads(raw)
        reply = super().send(raw)
        if request["cmd"] == "openBrowser":
            assert set(request) == {"id", "cmd"}  # Never sends a URL or notes.
        if request["cmd"] == "glass":
            data = request["data"]
            assert type(data["enabled"]) is bool and type(data["blur"]) is int
            assert 0 <= data["blur"] <= 32
            assert reply[1:] == [True, {
                "enabled": self.supported and data["enabled"],
                "supported": self.supported, "blur": False
            }], reply
            self.requests.append(data)
        elif request["cmd"] == "opacity":
            self.opacity.append(request["data"])
        return reply


def exercise(browser, html, host, width, engine):
    context = browser.new_context(viewport={"width": width, "height": 610},
                                  service_workers="block", locale="ru-RU")
    page = context.new_page()
    page.set_default_timeout(7000)
    page.route("**/*", lambda route: route_offline(route, html, None))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    host.bind(page)
    loc = page.locator
    root = loc("html")
    state = "desktop" if host.supported else "local"
    disk = host.root / "workspace.json"

    def open_studio():
        open_settings(page)
        loc("#fnsThemeLaunch").click()
        expect(loc("#fnsThemeDialog")).to_be_visible()

    def until(check):
        # wait_for_function uses eval for repeated polling; do not weaken CSP.
        for _ in range(120):
            if check():
                return
            page.wait_for_timeout(20)
        assert check(), (host.events[-4:], host.requests[-4:])

    def apply():
        loc("#fnsThemeApply").click()
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        until(lambda: page.evaluate("persisted===revision"))
        return json.loads(disk.read_text("utf-8"))["settings"]["designTheme"]

    try:
        page.goto(APP)
        loc('#langBtns [data-lang="ru"]').click()
        if loc("#trainNo").is_visible():
            loc("#trainNo").click()
        expect(loc("#navToggle")).to_be_visible()
        assert page.evaluate("fnsWin.platform") == host.kind
        assert host.events[0][0] == "load" and host.requests == []
        open_settings(page)
        selector=loc("#fnsWindowMaterial")
        expect(selector).to_have_value("solid")
        expect(loc("#bgOp, #appOp, #navPref-glassTheme")).to_have_count(0)
        selector.select_option("frosted")
        expect(root).to_have_attribute("data-fns-window", state)
        until(lambda: host.requests==[{"enabled": True, "blur": 18}])
        until(lambda: page.evaluate("persisted===revision"))
        saved_settings=json.loads(disk.read_text("utf-8"))["settings"]
        assert saved_settings["windowMaterial"]=="frosted"
        assert saved_settings["windowMaterialBackdrop"] is True

        # Theme Studio changes theme colors but not the explicit material.
        open_studio()
        expect(loc("#fnsGlassToggle, #fnsTheme-opacity")).to_have_count(0)
        loc("[data-theme-preset=midnight]").click()
        loc("#fnsThemeName").fill("Лёд тест")
        loc("#fnsThemeSaveProfile").click()
        stored=apply()
        assert stored["profiles"] and not stored["active"].get("glass", {}).get("enabled", False)
        colors=stored["active"]["colors"]
        palette="".join(colors[key] for key in ["base", "panel", "accent"])
        read_palette="window.fnsDesign?.browserPalette?.().join('').slice(0,22)"
        assert page.evaluate(read_palette)==palette
        page.evaluate("window.fnsWin.openBrowser()")
        assert ("openBrowser", "browser") in host.events
        saved=disk.read_bytes()
        count = len(host.requests)
        page.reload()
        expect(root).to_have_attribute("data-fns-window", state)
        assert host.requests[count:] == [{"enabled": True, "blur": 18}]
        # A display change must negotiate again, even if the radius is unchanged.
        page.evaluate("window.__fnsEvent('glassChanged')")
        expect(root).to_have_attribute("data-fns-window", state)
        assert len(host.requests) == count + 2
        if engine == "chromium":
            # The matchMedia listener runs asynchronously. Wait for the
            # compositor dispatch rather than comparing stale local fallback.
            low=len(host.requests)
            page.emulate_media(forced_colors="active")
            expect(root).to_have_attribute("data-fns-flat", "")
            expect(root).not_to_have_attribute("data-fns-clear", "")
            until(lambda: {"enabled": False, "blur": 0} in host.requests[low:])
            high=len(host.requests)
            page.emulate_media(forced_colors="none")
            expect(root).not_to_have_attribute("data-fns-flat", "")
            until(lambda: {"enabled": True, "blur": 18} in host.requests[high:])
            expect(root).to_have_attribute("data-fns-window", state)
        page.evaluate("window.__fnsEvent('blur')")
        assert host.opacity[-1] == 1
        page.evaluate("window.__fnsEvent('focus')")
        open_studio()
        loc("[data-theme-preset=paper]").click()
        assert page.evaluate(read_palette) == palette  # not the unsaved draft
        page.keyboard.press("Escape")
        expect(loc("#fnsThemeDialog")).to_be_hidden()
        expect(root).to_have_attribute("data-fns-window", state)
        assert disk.read_bytes() == saved
        # Returning to Solid leaves the selected profile intact.
        open_settings(page)
        loc("#fnsWindowMaterial").select_option("solid")
        until(lambda: page.evaluate("persisted===revision"))
        finished_settings=json.loads(disk.read_text("utf-8"))["settings"]
        assert finished_settings["windowMaterial"]=="solid"
        assert "windowMaterialBackdrop" not in finished_settings
        assert finished_settings["designTheme"]==stored
        assert page.evaluate(read_palette)==palette
        assert host.requests[-1]=={"enabled": False, "blur": 0}
        assert host.opacity and all(x==1 for x in host.opacity)
        count = len(host.requests)
        page.reload()
        expect(loc("#navToggle")).to_be_visible()
        assert not page.evaluate("document.documentElement.hasAttribute('data-fns-clear')")
        assert len(host.requests) == count
        page.evaluate("window.__fnsEvent('close')")
        until(lambda: host.events[-1] == ("close", "close"))
        assert json.loads(disk.read_text("utf-8"))["settings"]["designTheme"] == stored
        assert not errors, errors
    finally:
        if errors:
            print("Page errors:", errors)
        context.close()
    print(f"PASS {engine} {host.kind} {width}px {state}: real Rust IPC and disk, "
          "restore, display events, cancelled preview, close", flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--html", type=Path,
                     default=Path(__file__).resolve().parents[2] / "assets/index.html")
    cli.add_argument("--host", type=Path, required=True)
    cli.add_argument("--engine", choices=["chromium", "webkit"], default="chromium")
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = getattr(pw, args.engine).launch(executable_path=os.getenv(args.engine.upper()))
        try:
            for kind, width in [("windows", 560), ("linux", 900)]:
                for composited in [False, True]:
                    with tempfile.TemporaryDirectory(prefix="fns-glass-") as directory:
                        host = GlassHost(args.host, directory, kind, composited)
                        try:
                            exercise(browser, args.html.read_bytes(), host, width, args.engine)
                        finally:
                            host.close()
        finally:
            browser.close()
