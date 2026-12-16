#!/usr/bin/env bash
# API35 JVM checks, no real device required. See README.md in this directory.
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
javac="${FNS_JAVAC:-javac}"
deps=$(realpath "$FNS_ROBO_DEPS")
mkdir -p "$testdir/classes" "$testdir/com/android/tools"
printf 'android_merged_manifest=%s\nandroid_resource_apk=%s\nandroid_custom_package=org.fnsvault.fns\n' \
   "$src/AndroidManifest.xml" "$p" > "$testdir/com/android/tools/test_config.properties"
cp=$(find "$deps" -name '*.jar' ! -name 'android-all-*' | paste -sd:)
"$javac" --release 8 -encoding UTF-8 -cp "$app_classes:$sdk:$cp" -d "$testdir/classes" "$base/AndroidEntryTest.java" "$base/BrowserMobileTest.java"
(cd "$testdir"; java -Xmx1000m -Drobolectric.offline=true -Drobolectric.dependency.dir="$deps" \
   -Djava.library.path="$native" -cp ".:classes:$app_classes:$cp:$sdk" org.junit.runner.JUnitCore org.fnsvault.fns.AndroidEntryTest org.fnsvault.fns.BrowserMobileTest)
