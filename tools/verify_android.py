#!/usr/bin/env python3
"""Verify Android manifest, embedded interface, native ELF and ZIP alignment.

Usage: python3 tools/verify_android.py target/android-apk/FNS.apk
Set ANDROID_HOME to the SDK; pass --unsigned only for development builds.
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import struct
import subprocess
import zipfile
from render_ui import build as build_ui


def run(cmd):
    return subprocess.check_output([os.fspath(x) for x in cmd], text=True)


def check_elf(data, expected_machine):
    assert data[:7] == b"\x7fELF\x02\x01\x01", "64-bit little-endian ELF required"
    _, machine, _, _, phoff, *_ = struct.unpack_from("<HHIQQQ", data, 16)
    phentsize, phnum = struct.unpack_from("<HH", data, 54)
    assert machine == expected_machine and phentsize == 56 and 0 < phnum <= 128
    parsed = [struct.unpack_from("<IIQQQQQQ", data, phoff + i * phentsize) for i in range(phnum)]
    loads = [h for h in parsed if h[0] == 1]
    assert loads and all(h[7] >= 16 * 1024 and (h[3] - h[2]) % (16 * 1024) == 0 for h in loads)
    assert b"Java_org_fnsvault_fns_JniSession_nativeOpen" in data
    assert b"Java_org_fnsvault_fns_JniSession_nativeReceive" in data
    assert b"Java_org_fnsvault_fns_JniSession_nativeCompleteGlass" in data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--unsigned", action="store_true")
    flavor = parser.add_mutually_exclusive_group()
    flavor.add_argument("--preview", action="store_true")
    flavor.add_argument("--studio-preview", action="store_true")
    flavor.add_argument("--glass-preview", action="store_true")
    flavor.add_argument("--public-glass-preview", action="store_true")
    flavor.add_argument("--tour-preview", action="store_true")
    flavor.add_argument("--phone-preview", action="store_true")
    flavor.add_argument("--phone-hotfix", choices=("parallel", "in-place"))
    args = parser.parse_args()
    sdk = Path(os.environ["ANDROID_HOME"]).resolve()
    tools = sdk / "build-tools/35.0.0"
    ui = build_ui(android=True)

    badging = run([tools / "aapt2", "dump", "badging", args.apk])
    suffix = ".glasspreview" if args.glass_preview else ".studiopreview" if args.studio_preview else ".preview" if args.preview else ""
    if args.public_glass_preview:
        suffix = ".publicglasspreview"
        assert "application-label:'FNS 3.1 Public'" in badging
    if args.tour_preview:
        suffix = ".public38preview"
        assert "application-label:'FNS Tour Preview'" in badging
    if args.phone_preview:
        suffix = ".public391phonepreview"
        assert "application-label:'FNS 3.9.1'" in badging
    if args.phone_hotfix:
        suffix = ".public391phonepreview" if args.phone_hotfix == "in-place" else ".public392phonepreview"
        assert "application-label:'FNS 3.9.2'" in badging
    pkg = "org.fnsvault.fns" + suffix
    version_code, version = ("30901", "3.9.1") if args.phone_preview else ("30800", "3.8.0")
    if args.phone_hotfix:
        version_code, version = "30902", "3.9.2"
    assert re.search(rf"name='{re.escape(pkg)}'.*versionCode='{version_code}'.*versionName='{re.escape(version)}'", badging)
    if args.preview:
        assert "application-label:'FNS Preview'" in badging
    if args.studio_preview:
        assert "application-label:'FNS 3.0'" in badging
    if args.glass_preview:
        assert "application-label:'FNS 3.1'" in badging

    assert re.search(r"(?m)^(?:minSdkVersion|sdkVersion):'24'$", badging) and "targetSdkVersion:'35'" in badging
    assert "launchable-activity: name='org.fnsvault.fns.MainActivity'" in badging
    assert "android.permission.INTERNET" in badging
    assert "android.permission.MANAGE_EXTERNAL_STORAGE" not in badging
    assert "android.permission.CAMERA" not in badging
    assert "android.permission.RECORD_AUDIO" not in badging
    assert "android.permission.ACCESS_FINE_LOCATION" not in badging
    assert "android.permission.POST_NOTIFICATIONS" in badging
    assert "android.permission.SCHEDULE_EXACT_ALARM" in badging
    manifest = run([tools / "aapt2", "dump", "xmltree", "--file", "AndroidManifest.xml", args.apk])
    assert re.search(r":usesCleartextTraffic\([^)]*\)=false", manifest)
    browser = next(section for section in manifest.split("E: activity") if '="org.fnsvault.fns.BrowserActivity"' in section)
    assert re.search(r":exported\([^)]*\)=false", browser)
    assert f'="{pkg}:browser"' in browser or '=":browser"' in browser
    with zipfile.ZipFile(args.apk) as z:
        assert z.testzip() is None
        assert z.read("assets/index.html") == ui
        dex = z.read("classes.dex")
        assert dex.startswith(b"dex\n")
        assert b"Lorg/fnsvault/fns/BrowserActivity;" in dex
        for abi, machine in [("arm64-v8a", 183), ("x86_64", 62)]:
            p = f"lib/{abi}/libfns_native.so"
            assert z.getinfo(p).compress_type == zipfile.ZIP_STORED
            check_elf(z.read(p), machine)
            if args.phone_hotfix:
                assert b"\0flock\0" in z.read(p), "Android flock backend is missing"
        assert any(p.startswith("assets/licenses/") for p in z.namelist())
    print(run([tools / "zipalign", "-c", "-P", "16", "4", args.apk]), end="")
    if not args.unsigned:
        sig = run([tools / "apksigner", "verify", "--verbose", "--print-certs", args.apk])
        assert re.search(r"Verified using v2 scheme .*: true", sig)
        assert re.search(r"Verified using v3 scheme .*: true", sig)
        if args.phone_hotfix == "in-place":
            assert "Signer #1 certificate SHA-256 digest: 5aa3ad2d6eafba4c943219a88d32334c6c62e97a2f72864bdd22bccbad25484a" in sig
        print(sig, end="")
    print("UI SHA-256:", hashlib.sha256(ui).hexdigest())
    print(args.apk.name, args.apk.stat().st_size, hashlib.sha256(args.apk.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
