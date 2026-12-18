"""Read-only validation of the release APK. Does not launch any device or code."""
import argparse
import hashlib
from pathlib import Path
import re
import struct
import subprocess as sp
import tempfile
import zipfile

PKG = 'org.fnsvault.fns'
LAUNCH = PKG + '.MainActivity'
RECEIVER = PKG + '.ReminderReceiver'


def run(args):
    p = sp.run([str(x) for x in args], text=True, stdout=sp.PIPE, stderr=sp.PIPE, check=False)
    if p.returncode:
        raise AssertionError(f"{args[0]} (exit {p.returncode}):\n{p.stdout}\n{p.stderr}")
    return p.stdout


def class_names(dex: bytes) -> set[str]:
    """Read declared class descriptors from the class_defs section of DEX."""
    assert dex[:4] == b'dex\n' and dex[7] == 0
    n_str, o_str, n_typ, o_typ = struct.unpack_from('<IIII', dex, 56)
    count, start = struct.unpack_from('<II', dex, 96)
    result = set()
    for i in range(count):
        type_index, = struct.unpack_from('<I', dex, start + 32*i)
        assert type_index < n_typ
        string_index, = struct.unpack_from('<I', dex, o_typ + 4*type_index)
        assert string_index < n_str
        offset, = struct.unpack_from('<I', dex, o_str + 4*string_index)
        i = offset
        while dex[i] & 0x80:
            i += 1
        # Class names used here are all ASCII; ignore unrelated descriptors.
        result.add(dex[i+1:dex.index(0, i+1)].decode('utf-8', 'replace'))
    return result


def verify(apk: Path, bt: Path, html: Path = None, required_abis: tuple[str, ...] = (), package: str = PKG):
    bt = bt.resolve()
    cert = run([bt/'apksigner', 'verify', '-v', '--print-certs', apk])
    print(cert.strip())
    assert re.search(r'v2 scheme.*true',cert), "release must use APK Signature Scheme v2"
    run([bt/'zipalign', '-c', '-P', '16', '4', apk])
    aapt = bt/'aapt2'
    badging = run([aapt,'dump','badging',apk])
    assert f"package: name='{package}'" in badging, badging
    assert f"launchable-activity: name='{LAUNCH}'" in badging, badging
    manifests = run([aapt,'dump','xmltree','--file','AndroidManifest.xml',apk])
    assert 'android.intent.action.MAIN' in manifests and 'android.intent.category.LAUNCHER' in manifests
    assert 'android.permission.POST_NOTIFICATIONS' in manifests, "notification permission missing"
    assert 'android.permission.RECEIVE_BOOT_COMPLETED' in manifests, "reboot alarm recovery permission missing"
    assert 'android.intent.action.BOOT_COMPLETED' in manifests and 'android.intent.action.MY_PACKAGE_REPLACED' in manifests
    assert RECEIVER in manifests or '".ReminderReceiver"' in manifests, "alarm receiver missing"
    assert 'android.permission.WRITE_EXTERNAL_STORAGE' not in manifests, "SAF does not need broad storage access"
    assert 'android.permission.MANAGE_EXTERNAL_STORAGE' not in manifests, "SAF does not need broad storage access"
    with zipfile.ZipFile(apk) as z, tempfile.TemporaryDirectory(prefix='fns-apk-check-') as tmp:
        assert z.testzip() is None
        names = z.namelist()
        assert len(names)==len(set(names))
        assert not any(n.startswith('/') or '..' in n.split('/') or '\\' in n for n in names)
        classes = set().union(*(class_names(z.read(n)) for n in names if re.fullmatch(r'classes\d*\.dex',n)))
        for cls in [LAUNCH, RECEIVER]:
            assert 'L'+cls.replace('.','/')+';' in classes, f'{cls} is not defined in DEX'
        native = [n for n in names if n.startswith('lib/') and n.endswith('.so')]
        assert native, "no JNI libraries"
        abis = {n.split('/')[1] for n in native}
        assert set(required_abis) <= abis, (required_abis, abis)
        for n in native:
            f = Path(tmp)/Path(n).name
            f.write_bytes(z.read(n))
            elf = run(['readelf','-lW',f])
            loads = [line.split() for line in elf.splitlines() if line.strip().startswith('LOAD ')]
            assert loads and all(int(v[-1],0)>=16384 and int(v[1],0)%16384==int(v[2],0)%16384 for v in loads), (n, loads)
            assert z.getinfo(n).compress_type==zipfile.ZIP_STORED, n
            symbols = run(['readelf','--dyn-syms','-W',f])
            assert 'JNI_OnLoad' in symbols or 'Java_org_fnsvault_fns_' in symbols, n
        if html:
            expected = html.read_bytes()
            # Support asset-based delivery and a Rust-embedded renderer.
            locations = [n for n in names if (n.startswith('assets/') and n.endswith('.html')) or n in native]
            embedded = [n for n in locations if expected in z.read(n)]
            assert embedded, 'APK contains no byte-identical tested renderer'
            print('Exact renderer:', hashlib.sha256(expected).hexdigest(), ', '.join(embedded))
    print('\n'.join(x for x in badging.splitlines() if x.startswith(
        ('package:', 'sdkVersion:', 'targetSdkVersion:', 'native-code:', 'launchable-activity:'))))
    print('APK bytes:', apk.stat().st_size, 'SHA-256:', hashlib.sha256(apk.read_bytes()).hexdigest())
    print('PASS: signatures, entry activity, component permissions, 16 KiB ZIP/ELF, declared ABI, exact embedded HTML')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('apk', type=Path)
    cli.add_argument('build_tools', type=Path)
    cli.add_argument('--html', type=Path)
    cli.add_argument('--abi', action='append', default=[])
    cli.add_argument('--package', default=PKG, choices=(PKG, PKG+'.preview', PKG+'.studiopreview', PKG+'.glasspreview', PKG+'.publicglasspreview', PKG+'.public38preview', PKG+'.public39phonepreview', PKG+'.public391phonepreview', PKG+'.public392phonepreview'))
    args = cli.parse_args()
    verify(args.apk, args.build_tools, args.html, tuple(args.abi), args.package)
