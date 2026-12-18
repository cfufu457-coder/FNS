#!/usr/bin/env bash
# Build the Android Activity + same Rust core. No Gradle and no signing secrets in source.
set -euo pipefail
PROJ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJ"
: "${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK that includes platform and build-tools 35}"
BT="$ANDROID_HOME/build-tools/35.0.0"
SDK="$ANDROID_HOME/platforms/android-35/android.jar"
JAVA="${FNS_JAVAC:-javac}"
OUT="${FNS_ANDROID_OUT:-$PROJ/target/android-apk}"
CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PROJ/target}"
mkdir -p "$OUT" "$CARGO_TARGET_DIR"
OUT="$(cd "$OUT" && pwd)"
export CARGO_TARGET_DIR="$(cd "$CARGO_TARGET_DIR" && pwd)"
test -x "$BT/aapt2"
test -f "$SDK"
BASE_APK="${FNS_ANDROID_REUSE_38_CORE:-}"
HOTFIX="${FNS_ANDROID_PHONE_HOTFIX:-}"
if [[ -n "$HOTFIX" ]]; then
  [[ "$HOTFIX" == parallel || "$HOTFIX" == in-place ]] || {
    echo "FNS_ANDROID_PHONE_HOTFIX must be parallel or in-place" >&2; exit 2;
  }
  [[ -z "$BASE_APK" ]] || {
    echo "The hotfix requires rebuilding the native code." >&2; exit 2;
  }
  if [[ "$HOTFIX" == in-place && -z "${FNS_SIGNING_KEY:-}" ]]; then
    echo "An in-place update requires the original 3.9.1 signing key." >&2; exit 2
  fi
fi
if [[ "${FNS_ANDROID_JAVA_ONLY:-}" != 1 ]]; then
  for cmd in d8 zipalign apksigner; do test -x "$BT/$cmd"; done
  if [[ -n "$BASE_APK" ]]; then
    # The phone preview changes UI/Java only. Pin the original published APK
    # and disallow reusing its native code if the corresponding Rust inputs changed.
    [[ "${FNS_ANDROID_PHONE_PREVIEW:-}" == 1 ]]
    BASE="ec44bf5c5f04413d4a3b59b578119c333a41ff01"
    test -z "$(git status --porcelain --untracked-files=all -- src build.rs assets/doc-export)"
    git diff --quiet "$BASE" -- src build.rs assets/doc-export
    # A release-number bump is not a dependency change. Compare both files
    # byte-for-byte against the pinned tree except for FNS's own version.
    python3 - "$BASE" <<'PY'
from pathlib import Path
import subprocess, sys

for name in ("Cargo.toml", "Cargo.lock"):
    original = subprocess.check_output(["git", "show", f"{sys.argv[1]}:{name}"])
    old = b'name = "fns"\nversion = "3.8.0"\n'
    new = b'name = "fns"\nversion = "3.9.1"\n'
    if original.count(old) != 1 or Path(name).read_bytes() != original.replace(old, new):
        sys.exit(f"{name} changed beyond FNS's release version; rebuild with the NDK")
PY
    printf '%s  %s\n' 91202d5fec75592e111c1ac079650306ae1f1242e088c947fec8024f4dad1d7f "$BASE_APK" | sha256sum --check --status
    "$BT/apksigner" verify "$BASE_APK"
  else
    : "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to an official Android NDK r28 or newer}"
    NDK="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/${FNS_NDK_HOST:-linux-x86_64}/bin"
    for cmd in aarch64-linux-android24-clang x86_64-linux-android24-clang llvm-ar; do test -x "$NDK/$cmd"; done
  fi
fi

WORK="$(mktemp -d "$OUT/.build.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
SRC="$PROJ/android/app/src/main"
mkdir -p "$WORK"/{gen,classes,dex,assetroot,apkroot}
python3 "$PROJ/tools/render_ui.py" --android --output "$WORK/assetroot/index.html"
cp -a "$PROJ/licenses" "$WORK/assetroot/"
MANIFEST="$SRC/AndroidManifest.xml"
NAME="FNS"
LINK=()
if [[ -n "$HOTFIX" ]]; then
  PKG=org.fnsvault.fns.public392phonepreview
  if [[ "$HOTFIX" == in-place ]]; then PKG=org.fnsvault.fns.public391phonepreview; fi
  sed 's/android:label="@string\/app_name"/android:label="FNS 3.9.2"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package "$PKG" --custom-package org.fnsvault.fns --version-code 30902 --version-name 3.9.2 --replace-version)
  NAME="FNS-3.9.2-Android-Hotfix"
elif [[ "${FNS_ANDROID_PHONE_PREVIEW:-}" == 1 ]]; then
  # Distinct label and ID: the 3.9.0 signer is unavailable. Leave its data intact.
  sed 's/android:label="@string\/app_name"/android:label="FNS 3.9.1"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.public391phonepreview --custom-package org.fnsvault.fns --version-code 30901 --version-name 3.9.1 --replace-version)
  NAME="FNS-3.9.1-Android-Preview"
elif [[ "${FNS_ANDROID_TOUR_PREVIEW:-}" == 1 ]]; then
  # Different package and data directory: keep older installs untouched.
  sed 's/android:label="@string\/app_name"/android:label="FNS Tour Preview"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.public38preview --custom-package org.fnsvault.fns)
  NAME="FNS-3.8.0-Android-Preview"
elif [[ "${FNS_ANDROID_PUBLIC_GLASS_PREVIEW:-}" == 1 ]]; then
  # The public preview has its own signing identity and data directory.
  sed 's/android:label="@string\/app_name"/android:label="FNS 3.1 Public"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.publicglasspreview --custom-package org.fnsvault.fns)
  NAME="FNS-Public-Glass-Preview"
elif [[ "${FNS_ANDROID_GLASS_PREVIEW:-}" == 1 ]]; then
  # Install separately from all earlier previews. This is not a migration.
  sed 's/android:label="@string\/app_name"/android:label="FNS 3.1"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.glasspreview --custom-package org.fnsvault.fns)
  NAME="FNS-Glass-Preview"
elif [[ "${FNS_ANDROID_STUDIO_PREVIEW:-}" == 1 ]]; then
  # Separate only when the previous Preview signer is unavailable. An
  # ordinary update must use the previous package and its original key.
  sed 's/android:label="@string\/app_name"/android:label="FNS 3.0"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.studiopreview --custom-package org.fnsvault.fns)
  NAME="FNS-Studio-Preview"
elif [[ "${FNS_ANDROID_PREVIEW:-}" == 1 ]]; then
  # A separate package preserves every existing installation and workspace.
  # ABI symbols and activity names remain the canonical Java package.
  sed 's/android:label="@string\/app_name"/android:label="FNS Preview"/' "$MANIFEST" > "$WORK/AndroidManifest.xml"
  MANIFEST="$WORK/AndroidManifest.xml"
  LINK+=(--rename-manifest-package org.fnsvault.fns.preview --custom-package org.fnsvault.fns)
  NAME="FNS-Preview"
fi
"$BT/aapt2" compile --dir "$SRC/res" -o "$WORK/resources.zip"
"$BT/aapt2" link -I "$SDK" --manifest "$MANIFEST" "${LINK[@]}" \
  -A "$WORK/assetroot" --java "$WORK/gen" \
  --min-sdk-version 24 --target-sdk-version 35 \
  -o "$WORK/resources.apk" "$WORK/resources.zip"
mapfile -d '' -t javafiles < <(find "$SRC/java" "$WORK/gen" -name '*.java' -print0)
"$JAVA" -encoding UTF-8 -source 8 -target 8 -classpath "$SDK" -d "$WORK/classes" "${javafiles[@]}"
if [[ "${FNS_ANDROID_JAVA_ONLY:-}" == 1 ]]; then
  # JVM/Robolectric tests run the same classes with a host JNI build.
  mkdir -p "$OUT/java-test"
  if [[ -d "$OUT/java-test/classes" ]]; then mv "$OUT/java-test/classes" "$WORK/previous-classes"; fi
  mv "$WORK/classes" "$OUT/java-test/"
  cp "$WORK/resources.apk" "$OUT/java-test/resources.apk"
  printf '%s\n' "$OUT/java-test"
  exit 0
fi
mapfile -d '' -t classfiles < <(find "$WORK/classes" -name '*.class' -print0)
"$BT/d8" --release --min-api 24 --lib "$SDK" --output "$WORK/dex" "${classfiles[@]}"
cp "$WORK/dex/classes.dex" "$WORK/apkroot/"

if [[ -n "$BASE_APK" ]]; then
  unzip -q "$BASE_APK" lib/arm64-v8a/libfns_native.so lib/x86_64/libfns_native.so -d "$WORK/apkroot"
else
  export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$NDK/aarch64-linux-android24-clang"
  export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="$NDK/x86_64-linux-android24-clang"
  export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-Clink-arg=-Wl,-z,max-page-size=16384"
  export CARGO_TARGET_X86_64_LINUX_ANDROID_RUSTFLAGS="-Clink-arg=-Wl,-z,max-page-size=16384"
  export CC_aarch64_linux_android="$CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER"
  export CC_x86_64_linux_android="$CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER"
  export AR_aarch64_linux_android="$NDK/llvm-ar"
  export AR_x86_64_linux_android="$NDK/llvm-ar"
  for pair in "aarch64-linux-android:arm64-v8a" "x86_64-linux-android:x86_64"; do
    target="${pair%%:*}"; abi="${pair#*:}"
    cargo build --locked --release --lib --features android-jni --target "$target"
    mkdir -p "$WORK/apkroot/lib/$abi"
    cp "$CARGO_TARGET_DIR/$target/release/libfns_native.so" "$WORK/apkroot/lib/$abi/"
  done
fi
cp "$WORK/resources.apk" "$WORK/unaligned.apk"
(cd "$WORK/apkroot" && zip -q -0 -r "$WORK/unaligned.apk" classes.dex lib)
"$BT/zipalign" -f -P 16 4 "$WORK/unaligned.apk" "$WORK/aligned.apk"
if [[ -n "${FNS_SIGNING_KEY:-}" ]]; then
  : "${FNS_SIGNING_ALIAS:?Provide FNS_SIGNING_ALIAS}"
  : "${FNS_SIGNING_PASSWORD:?Provide FNS_SIGNING_PASSWORD}"
  export FNS_SIGNING_PASSWORD
  "$BT/apksigner" sign --ks "$FNS_SIGNING_KEY" --ks-key-alias "$FNS_SIGNING_ALIAS" \
    --ks-pass env:FNS_SIGNING_PASSWORD --v1-signing-enabled true --v2-signing-enabled true \
    --v3-signing-enabled true --v4-signing-enabled false --out "$WORK/signed.apk" "$WORK/aligned.apk"
  "$BT/apksigner" verify --verbose "$WORK/signed.apk"
  if [[ "$HOTFIX" == in-place ]]; then
    CERT="$("$BT/apksigner" verify --print-certs "$WORK/signed.apk" |
      sed -n 's/^Signer #1 certificate SHA-256 digest: //p')"
    [[ "$CERT" == 5aa3ad2d6eafba4c943219a88d32334c6c62e97a2f72864bdd22bccbad25484a ]] || {
      echo "Signer does not match the 3.9.1 release; refusing to publish an in-place APK." >&2; exit 2;
    }
  fi
  "$BT/zipalign" -c -P 16 4 "$WORK/signed.apk"
  mv "$WORK/signed.apk" "$OUT/$NAME.apk"
  printf '%s\n' "$OUT/$NAME.apk"
else
  "$BT/zipalign" -c -P 16 4 "$WORK/aligned.apk"
  mv "$WORK/aligned.apk" "$OUT/$NAME-unsigned.apk"
  printf '%s\n' "$OUT/$NAME-unsigned.apk"
fi
