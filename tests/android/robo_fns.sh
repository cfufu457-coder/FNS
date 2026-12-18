#!/usr/bin/env bash
# API 35 JVM checks / optional compatibility pass. See README.md in this directory.
set -euo pipefail
p=$(realpath "${1:?Usage: robo_fns.sh APK HOST_LIB_DIRECTORY APP_CLASS_DIRECTORY}")
native=$(realpath "${2:?Missing host JNI .so directory}")
app_classes=$(realpath "${3:?Missing build_android.sh java-only classes directory}")
: "${ANDROID_HOME:?Set ANDROID_HOME to a local Android SDK with platform android-35}"
: "${FNS_ROBO_DEPS:?Set FNS_ROBO_DEPS to an absolute offline Robolectric dependency directory}"
testdir=$(mktemp -d)
trap 'rm -rf -- "$testdir"' EXIT
base=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$base/../.." && pwd)
src="$root/android/app/src/main"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
# Use the tested artifact, not the canonical Java namespace, for the
# Android application ID. Keep explicit CI assertions when supplied.
package=$("$ANDROID_HOME/build-tools/35.0.0/aapt2" dump badging "$p" |
    sed -n "s/^package: name='\\([^']*\\)'.*/\\1/p")
case "$package" in
    org.fnsvault.fns|org.fnsvault.fns.preview|org.fnsvault.fns.studiopreview|org.fnsvault.fns.glasspreview|org.fnsvault.fns.publicglasspreview|org.fnsvault.fns.public38preview|org.fnsvault.fns.public39phonepreview|org.fnsvault.fns.public391phonepreview|org.fnsvault.fns.public392phonepreview) ;;
    *) echo "Unexpected Android package: $package" >&2; exit 1 ;;
esac
if [[ -n "${FNS_TEST_PACKAGE:-}" && "$FNS_TEST_PACKAGE" != "$package" ]]; then
    echo "Expected $FNS_TEST_PACKAGE, found $package." >&2; exit 1
fi
export FNS_TEST_PACKAGE="$package"
javac="${FNS_JAVAC:-javac}"
deps=$(realpath "$FNS_ROBO_DEPS")
mkdir -p "$testdir/classes" "$testdir/com/android/tools"
printf 'android_merged_manifest=%s\nandroid_resource_apk=%s\nandroid_custom_package=org.fnsvault.fns\n' \
   "$src/AndroidManifest.xml" "$p" > "$testdir/com/android/tools/test_config.properties"
cp=$(find "$deps" -name '*.jar' ! -name 'android-all-*' | paste -sd:)
api=${FNS_ROBO_API:-35}
case "$api" in
    35) tests=("$base/"*Test.java) ;;
    24|28|33|34) tests=("$base/AndroidCompatibilityTest.java") ;;
    *) echo "Use a single supported API: 24, 28, 33, 34 or 35." >&2; exit 2 ;;
esac
names=()
for file in "${tests[@]}"; do
   name=${file##*/}
   names+=("org.fnsvault.fns.${name%.java}")
done
"$javac" --release 8 -encoding UTF-8 -cp "$app_classes:$sdk:$cp" -d "$testdir/classes" \
    "${tests[@]}" "$base/BrowserAddressSmoke.java"
java -cp "$testdir/classes:$app_classes" org.fnsvault.fns.BrowserAddressSmoke
(cd "$testdir"; java -Xmx1000m -Drobolectric.offline=true -Drobolectric.enabledSdks="$api" \
   -Drobolectric.dependency.dir="$deps" \
   -Djava.library.path="$native" -cp ".:classes:$app_classes:$cp:$sdk" org.junit.runner.JUnitCore "${names[@]}")
