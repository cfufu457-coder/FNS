#!/usr/bin/env python3
"""Regenerate the single offline WebView document; no network or third-party packages."""
import argparse
from base64 import b64encode
import hashlib
import os
from pathlib import Path
import re
import sys

ASSETS = Path(__file__).resolve().parents[1] / "assets"
OUT = ASSETS / "index.html"


CORE = ("fonts.css", "icons.css", "icons.js", "sanitize.js", "bridge.js", "storage.js", "interchange.js")
FEATURES = (
    "mobile.css", "touch.js", "card-color.js", "font-picker.js", "planner.css", "planner-core.js",
    "planner.js", "document-export.js", "daily.css", "daily.js",
    "navigator.css", "navigator.js", "onboarding.css", "tour-lessons.js", "onboarding.js",
    "assistant-profile.css", "assistant-profile.js",
    "browser-launcher.js", "photo-transfer.js", "note-video.js", "note-video.css", "note-transfer.js", "shortcuts.css", "shortcuts.js",
    "mobile-editor.css",
    "mobile-editor.js",
    "mobile-board.css",
    "mobile-shell.css",
    "mobile-shell.js",
    "browser-notes.js", "mobile-utility.css", "mobile-utility.js",
    "theme-core.js", "design.js", "design.css", "wallpaper.js", "wallpaper.css", "redesign-planner.css", "abr-codec.js", "stamp-tools.js", "sketch.js", "sketch.css", "presentation.js", "presentation-view.js", "presentation.css", "redesign.css", "redesign.js", "note-mode.css", "note-mode.js", "note-draw.css", "note-draw.js", "note-effects.js", "note-effects-ui.js", "canvas_modules.js", "canvas_modules.css", "board-reference-links.js", "slim-desktop.js", "slim-desktop.css", "extensions.js", "extensions.css",
)


def build(partial=False, android=False):
    template = (ASSETS / "template.html").read_text(encoding="utf-8")
    for fragment in CORE + FEATURES:
        needle = "<!-- include:" + fragment + " -->"
        if template.count(needle) != 1:
            raise ValueError(f"Expected one placeholder for {fragment}")
        path = ASSETS / fragment
        if partial and fragment in FEATURES and not path.exists():
            template = template.replace(needle, "")
            continue
        text = path.read_text(encoding="utf-8")
        if not text.strip() or re.search(r"</(?:script|style)\b", text, re.I):
            raise ValueError(f"Invalid fragment: {fragment}")
        template = template.replace(needle, text)
    # Assets optional by design: a publisher may distribute source without
    # a privately licensed character image. Only the rendered sprite is used.
    path = Path(os.environ["FNS_MASCOT_FILE"]) if os.environ.get("FNS_MASCOT_FILE") else ASSETS / "mascot.webp"
    mascot_css = ""
    if path.is_file():
        art = path.read_bytes()
        if len(art) > 85_000 or art[:4] != b"RIFF" or art[8:12] != b"WEBP":
            raise ValueError("Expected WebP mascot, up to 85 KiB")
        mascot_css = ':root{--fns-mascot-image:url("data:image/webp;base64,' + b64encode(art).decode("ascii") + '")}'
    if template.count("@FNS_MASCOT_CSS@") != 1:
        raise ValueError("Expected one mascot slot")
    template = template.replace("@FNS_MASCOT_CSS@", mascot_css)
    if android:
        for name, tag, closing in (
            ("android-phone.css", "style", "</head>"),
            ("android-phone-workspaces.css", "style", "</head>"),
            ("android-phone.js", "script", "</body>"),
        ):
            fragment = (ASSETS / name).read_text(encoding="utf-8")
            if template.count(closing) != 1 or not fragment.strip() or re.search(r"</(?:script|style)\b", fragment, re.I):
                raise ValueError(f"Invalid Android fragment: {name}")
            template = template.replace(closing, f"<{tag}>\n{fragment}\n</{tag}>\n{closing}")
    scripts = re.findall(r"<script>(.*?)</script>", template, flags=re.DOTALL)
    if not scripts or len(scripts) != template.count("<script") or "<!-- include:" in template:
        raise ValueError("Unexpected script tag or unexpanded include")
    hashes = ["'sha256-" + b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() + "'" for s in scripts]
    if template.count("@SCRIPT_HASHES@") != 1:
        raise ValueError("Expected one script-src slot")
    document = template.replace("@SCRIPT_HASHES@", " ".join(hashes))
    # All hosts load this exact bundled UTF-8 payload. Desktop must serve it
    # through an intercepted app-local resource when over NavigateToString's cap.
    if len(document.encode("utf-8")) >= 2 * 1024**2:
        raise ValueError("Offline renderer exceeds the 2 MiB UTF-8 budget")
    return document.encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if checked-in index.html is stale")
    parser.add_argument("--partial", action="store_true", help="dev only: omit missing feature fragments")
    parser.add_argument("--android", action="store_true", help="render the Android-only phone interface")
    parser.add_argument("--output", type=Path, help="override output/check path")
    args = parser.parse_args()
    if args.android and args.output is None:
        parser.error("--android requires --output to avoid replacing the desktop renderer")
    if args.check and args.partial:
        parser.error("--check requires all fragments")
    page = build(args.partial, args.android)
    output = args.output or OUT
    if args.check:
        if not output.exists() or output.read_bytes() != page:
            sys.exit("Stale assets/index.html. Run python3 tools/render_ui.py")
    else:
        output.write_bytes(page)
    print(f"index.html: {len(page)} bytes; SHA256: {hashlib.sha256(page).hexdigest()}")


if __name__ == "__main__":
    main()
