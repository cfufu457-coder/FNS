#!/usr/bin/env python3
"""Verify an FNS x86-64 ELF release without starting it (requires readelf).

python3 tools/verify_linux.py target/release/fns [--smoke]
--smoke only for your own trusted build: runs seven no-display entry paths
in a disposable profile. Neither check substitutes for a real GTK desktop.
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = {
    'libgtk-3.so.0', 'libgdk-3.so.0', 'libgdk_pixbuf-2.0.so.0',
    'libgio-2.0.so.0', 'libgobject-2.0.so.0', 'libglib-2.0.so.0',
    'libwebkit2gtk-4.1.so.0', 'libjavascriptcoregtk-4.1.so.0',
}
SYSTEM = {
    'libgcc_s.so.1', 'libm.so.6', 'libc.so.6', 'ld-linux-x86-64.so.2',
    'libpthread.so.0', 'libdl.so.2', 'librt.so.1',
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def verify(path):
    path = path.resolve(strict=True)
    data = path.read_bytes()
    require(data[:7] == b'\x7fELF\x02\x01\x01', 'not a little-endian ELF64')
    require(data[16:20] == b'\x03\x00\x3e\x00', 'not an x86-64 PIE')

    def elf(flag):
        return subprocess.check_output(
            ['readelf', '-W', flag, str(path)], text=True,
            env={**os.environ, 'LC_ALL': 'C'}, timeout=30
        )

    program = elf('-l')
    dynamic = elf('-d')
    versions = elf('-V')
    require('/lib64/ld-linux-x86-64.so.2' in program, 'unexpected interpreter')
    require(re.search(r'\bGNU_STACK\b.*\sRW\s', program), 'executable or missing stack flags')
    require('GNU_RELRO' in program and 'BIND_NOW' in dynamic, 'missing full RELRO')
    require(not re.search(r'\bLOAD\s.*\sRW\s*E\s', program), 'writable executable segment')
    require(not re.search(r'\((?:RPATH|RUNPATH|TEXTREL)\)', dynamic), 'unexpected path or textrel')
    needed = set(re.findall(r'\(NEEDED\).*?\[(.*?)\]', dynamic))
    require(RUNTIME <= needed, 'missing GTK/WebKit dependencies')
    extra = needed - RUNTIME - SYSTEM
    require(not extra, 'unexpected library dependencies: ' + ', '.join(sorted(extra)))
    # Check the version *needs* table: even an optional weak function can
    # introduce a required glibc version when linked against a newer SDK.
    needs = [tuple(map(int, x.split('.'))) for x in re.findall(
        r'Name:\s+GLIBC_(\d+(?:\.\d+)+)\s+Flags:\s+none', versions
    )]
    require(needs, 'no glibc version data')
    maximum = max(needs)
    require(maximum <= (2, 34), f'glibc > 2.34 required: {maximum}')
    for name in ['index.html', 'icon.png']:
        asset = (ROOT / 'assets' / name).read_bytes()
        require(0 < len(asset) < 2 * 1024 * 1024 and asset in data, f'bad embedded {name}')
    print(f'{path.name}: Linux x86-64 PIE, NX, RELRO, GTK 3 + WebKitGTK 4.1, exact UI and icon OK')
    print('Maximum required glibc version:', '.'.join(map(str, maximum)))
    print('Bytes:', len(data), 'SHA256:', hashlib.sha256(data).hexdigest())


def smoke(path):
    path = path.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='fns-linux-check-') as name:
        root = Path(name)
        env = {
            'HOME': name, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8',
            'XDG_DATA_HOME': str(root / 'data'), 'XDG_CONFIG_HOME': str(root / 'config'),
            'XDG_CACHE_HOME': str(root / 'cache'), 'GDK_BACKEND': 'x11', 'DISPLAY': '',
        }

        def launch(args, expected):
            run = subprocess.run(
                [str(path), *args], cwd=name, env=env, stdin=subprocess.DEVNULL,
                capture_output=True, timeout=15, encoding='utf-8'
            )
            require(run.returncode == 1 and expected in run.stderr, f'{args}: {run.stderr!r}')
            require('CRITICAL' not in run.stderr and 'undefined symbol' not in run.stderr,
                    f'GTK or loader error on {args}: {run.stderr!r}')

        store = root / 'data' / 'fns-rust'
        launch(['--browser'], 'GTK не нашёл дисплей')
        launch(['--browser', 'ignored'], 'не принимает адреса')
        palette = '--palette=#ffeedd#334455#0000ff'
        launch(['--browser', palette], 'GTK не нашёл дисплей')
        launch(['--browser', palette + ';'], 'не принимает адреса')
        launch(['--browser', palette, 'ignored'], 'не принимает адреса')
        require(not store.exists(), 'browser path accessed the workspace')
        launch([], 'GTK не нашёл дисплей')
        launch(['--fns-autostart'], 'GTK не нашёл дисплей')
        require(not (root / 'config' / 'autostart').exists(), 'unexpected startup registration')
        require(not list(store.glob('workspace*.json')), 'failed launch created a workspace')
    print('Seven isolated Linux no-display paths OK (no native window)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('elf', type=Path)
    parser.add_argument('--smoke', action='store_true', help='run only a trusted local build')
    args = parser.parse_args()
    verify(args.elf)
    if args.smoke:
        smoke(args.elf)
