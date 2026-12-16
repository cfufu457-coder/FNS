#!/usr/bin/env python3
"""Check an FNS PE release without running it. Python 3, no dependencies.

Usage: python tools/verify_windows.py path/to/FNS.exe [--msvc]
The release checks do not replace a real Windows launch.
"""
import argparse
import hashlib
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
LOADER_SHA256 = '86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5'
SYSTEM = set('''advapi32 bcrypt bcryptprimitives combase comctl32 comdlg32 crypt32
                dwmapi gdi32 kernel32 msimg32 msvcrt ntdll ole32 oleaut32
                platform runtimeobject secur32 shcore shell32 shlwapi user32
                userenv uxtheme version winhttp winmm ws2_32'''.split())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def verify(path, msvc=False):
    data = path.read_bytes()

    def read(offset, fmt):
        return struct.unpack_from('<' + fmt, data, offset)

    require(data[:2] == b'MZ', 'not an EXE')
    (pe,) = read(60, 'I')
    require(data[pe:pe + 4] == b'PE\x00\x00', 'missing PE header')
    machine, count, _, _, _, opt_len, flags = read(pe + 4, 'HHIIIHH')
    require(machine == 0x8664 and flags & 2 and not flags & 0x2000, 'not x86-64 PE executable')
    opt = pe + 24
    require(read(opt, 'H') == (0x20b,), 'not PE32+')
    subsystem, dllflags = read(opt + 68, 'HH')
    require(subsystem == 2, 'not a GUI app')
    require((dllflags & 0x140) == 0x140, 'missing ASLR or NX')
    sections = [read(opt + opt_len + i * 40 + 8, 'IIII') for i in range(count)]

    def offset(rva):
        for _, base, raw_size, raw_start in sections:
            if base <= rva < base + raw_size:
                return raw_start + rva - base
        raise ValueError('bad section offset')

    def directory(index):
        return read(opt + 112 + index * 8, 'II')

    imported = set()
    imports, length = directory(1)
    start = offset(imports)
    for i in range(start, start + length, 20):
        (name,) = read(i + 12, 'I')
        if not name:
            break
        pos = offset(name)
        module = data[pos:data.index(b'\0', pos)].decode('ascii').lower()
        require(module.endswith('.dll'), 'unexpected import: ' + module)
        imported.add(module)
        require(module[:-4] in SYSTEM or module.startswith(('api-ms-win-', 'ext-ms-win-')),
                'non-system dependency: ' + module)
    require(imported, 'no imports')
    require(directory(13) == (0, 0), 'unexpected delay-loaded dependencies')

    resources, _ = directory(2)
    root = offset(resources)
    leaves = {}

    def visit(at, identifiers=()):
        names, ids = read(root + at + 12, 'HH')
        for i in range(names + ids):
            ident, ref = read(root + at + 16 + i * 8, 'II')
            key = identifiers + (ident,)
            if ref & 0x80000000:
                require(len(key) < 3, 'bad resource nesting')
                visit(ref & 0x7fffffff, key)
            else:
                rva, size = read(root + ref, 'II')
                pos = offset(rva)
                leaves[key[:2]] = data[pos:pos + size]

    visit(0)
    ico = (ASSETS / 'windows' / 'FNS.ico').read_bytes()
    (frames,) = struct.unpack_from('<H', ico, 4)
    require(frames >= 7, 'missing icon sizes')
    group = leaves[14, 101]
    require(struct.unpack_from('<H', group, 4)[0] == frames, 'wrong icon count')
    for i in range(frames):
        source_len, source = struct.unpack_from('<II', ico, i * 16 + 6 + 8)
        (ident,) = struct.unpack_from('<H', group, i * 14 + 6 + 12)
        require(leaves[3, ident] == ico[source:source + source_len], 'icon mismatch')
    version = leaves[16, 1]
    require('FNS.exe'.encode('utf-16le') in version, 'version info not present')
    metadata = (ROOT / 'Cargo.toml').read_text(encoding='utf-8')
    match = re.search(r'^version\s*=\s*"(\d+\.\d+\.\d+)"', metadata, re.M)
    require(match, 'missing package version')
    expected = match[1] + '.0'
    require(expected.encode('utf-16le') in version, 'wrong Windows version string')
    # VS_VERSIONINFO's fixed value starts at a DWORD boundary following
    # its six-byte header and the NUL-terminated UTF-16 key.
    key = 'VS_VERSION_INFO\0'.encode('utf-16le')
    require(version[6:6 + len(key)] == key, 'bad Windows version key')
    fixed = (6 + len(key) + 3) & ~3
    signature, _, file_ms, file_ls, product_ms, product_ls = struct.unpack_from('<6I', version, fixed)
    require(signature == 0xFEEF04BD, 'bad VS_FIXEDFILEINFO signature')
    for ms, ls in [(file_ms, file_ls), (product_ms, product_ls)]:
        actual = '.'.join(map(str, (ms >> 16, ms & 0xFFFF, ls >> 16, ls & 0xFFFF)))
        require(actual == expected, f'Windows resource version {actual} != {expected}')
    manifest = leaves[24, 1]
    require(manifest == (ASSETS / 'windows' / 'FNS.manifest').read_bytes(), 'wrong manifest')
    identity = ET.fromstring(manifest).find('{urn:schemas-microsoft-com:asm.v1}assemblyIdentity')
    require(identity is not None and identity.get('version') == expected, 'wrong manifest version')
    require(b'asInvoker' in manifest and b'PerMonitorV2' in manifest, 'manifest flags')
    for name, rid in [('LICENSE', 102), ('NOTICE', 103)]:
        expected = (ROOT / 'licenses' / f'Microsoft-WebView2-{name}.txt').read_bytes()
        require(leaves[10, rid] == expected, 'WebView2 ' + name)
    ui = (ASSETS / 'index.html').read_bytes()
    require(ui in data, 'embedded interface differs from assets/index.html')
    require(len(ui) < 2 * 1024 * 1024, 'HTML exceeds the shared UTF-8 bundle budget')
    # The origin must be in the executable in addition to the UI itself.
    # This static check cannot emulate WebView2 URL interception.
    require(b'https://workspace.fns.invalid/index.html' in data, 'trusted local document URL absent')
    if not msvc:
        loader = (ASSETS / 'windows' / 'WebView2Loader.dll').read_bytes()
        require(hashlib.sha256(loader).hexdigest() == LOADER_SHA256, 'unexpected SDK loader')
        require(loader in data, 'missing embedded loader')
    print(f'{path.name}: x64 PE GUI, ASLR+NX, {frames} icon sizes, manifest, version, licenses, exact UI OK')
    print('Imports: ' + ', '.join(sorted(imported)))
    print('Bytes:', len(data), 'SHA256:', hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('--msvc', action='store_true', help='statically linked SDK loader')
    args = parser.parse_args()
    verify(args.exe, args.msvc)
