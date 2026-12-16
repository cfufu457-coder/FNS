"""Simulate delayed native ACKs against the exact embedded page, no local file writes.

Set CHROMIUM to override the Playwright browser. The transport is synthetic;
the renderer and its actual JS storage, busy-state and close code are unmodified.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright


HTML = (Path(__file__).resolve().parents[2] / "assets/index.html").read_text(encoding="utf-8")
EMPTY = {"boards": [], "boardLinks": [],
         "settings": {"lang": "ru", "transition": False, "askTrain": False, "cutsceneOn": False}}


def open_view(browser, api):
    page = browser.new_page(viewport={"width": 1440, "height": 920})
    page.set_default_timeout(5000)
    page.context.set_offline(True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url))
    page.evaluate("""api => {
       window.packets = [];
       const transport = {
          postMessage(raw) {
             const p = JSON.parse(raw);
             window.packets.push(p);
             if (['top', 'opacity', 'cancelClose'].includes(p.cmd)) {
               queueMicrotask(() => window.__fnsReply(p.id, true, null));
             }
          }
       };
       if (api === 'windows') {
         window.chrome ||= {};
         window.chrome.webview = transport;
       } else {
         window.webkit = { messageHandlers: {fns: transport} };
       }
    }""", api)
    page.set_content(HTML)
    page.wait_for_function("() => window.packets.some(p=>p.cmd==='load')")
    assert page.evaluate("window.fnsWin.native")
    page.evaluate("() => {window.__fnsEvent('blur');window.__fnsEvent('focus')}")
    return page, errors


def reply(page, packet, ok, value):
    page.evaluate("args => window.__fnsReply(...args)", [packet["id"], ok, value])


def packets(page, cmd):
    return page.evaluate("cmd => window.packets.filter(p=>p.cmd===cmd)", cmd)


def await_packets(page, cmd, count):
    page.wait_for_function("([cmd,n])=>window.packets.filter(p=>p.cmd===cmd).length >= n",
                           arg=[cmd, count])
    result = packets(page, cmd)
    assert len(result) == count
    return result[-1]


def fail_read(browser, api, explicit):
    page, errors = open_view(browser, api)
    try:
        # A failed read and an invalid workspace must never silently become
        # an empty workspace, even if a window-close follows immediately.
        request = await_packets(page, "load", 1)
        reply(page, request, not explicit, "Read error" if explicit else {"boards": [None]})
        page.locator("#storageIssue").wait_for(state="visible")
        assert page.evaluate("document.body.inert && !started")
        page.evaluate("window.__fnsEvent('close')")
        await_packets(page, "close", 1)
        assert not packets(page, "save")
        assert not errors, errors
    finally:
        page.close()


def delayed_ack(browser, api):
    page, errors = open_view(browser, api)
    try:
        reply(page, await_packets(page, "load", 1), True, EMPTY)
        page.wait_for_function("started && !document.body.inert")
        # Deliberately hold the OS alarm reply across both disk writes.
        reminders = await_packets(page, "syncReminders", 1)
        page.locator("#newBoard").click()
        page.locator("#add").click()
        # Freeze the first write to keep a real edit in flight across close.
        page.locator("#nfEditor").fill("Старая строка")
        first = await_packets(page, "save", 1)
        page.locator("#nfEditor").fill("Последнее изменение 🧵")
        page.evaluate("() => {window.__fnsEvent('close');window.__fnsEvent('close')}")
        assert not packets(page, "close")
        assert len(packets(page, "save")) == 1
        assert page.evaluate("document.body.inert")
        reply(page, first, True, None)
        last = await_packets(page, "save", 2)
        persisted = last["data"]["boards"][0]["notes"][0]
        assert persisted["text"] == "Последнее изменение 🧵"
        assert "Последнее изменение 🧵" in persisted["html"]
        assert not packets(page, "close")
        # A stale duplicate ACK cannot release the close barrier.
        reply(page, first, True, None)
        assert not packets(page, "close")
        reply(page, last, True, None)
        assert not packets(page, "close"), "alarm sync has not finished"
        reply(page, reminders, True, {"available": False, "exact": False})
        await_packets(page, "close", 1)
        assert len(packets(page, "save")) == 2
        assert not errors, errors
    finally:
        page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for api in ("windows", "linux"):
                fail_read(browser, api, True)
                fail_read(browser, api, False)
                delayed_ack(browser, api)
                print(api, "simulated transport: read error, invalid workspace, delayed save + close: PASS")
        finally:
            browser.close()
