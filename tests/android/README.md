# Android QA

Run these checks from the project's root directory. Python checks only need
Python 3, the Android SDK build-tools and GNU binutils `readelf`:

```sh
python3 tests/android/verify_apk.py FNS.apk "$ANDROID_HOME/build-tools/35.0.0" \
  --abi arm64-v8a --abi x86_64 --html assets/index.html
```

For 3.9.1 Phone Preview, use `FNS_ANDROID_PHONE_PREVIEW=1` and
`FNS_TEST_PACKAGE=org.fnsvault.fns.public391phonepreview`. This is a separate
app: keep 3.9.0 installed until you export and verify your workspace backup.
Render and test the Android document with its phone-specific interface:

```sh
python3 tools/render_ui.py --android --output /tmp/fns-phone-index.html
python3 tests/ui/android_phone_redesign.py --html /tmp/fns-phone-index.html
python3 tools/verify_android.py FNS-3.9.1-Android-Preview.apk --phone-preview
```

With a clone containing the exact 3.8.0 baseline, the preview can reuse its
unaltered Rust Android binaries via `FNS_ANDROID_REUSE_38_CORE=/path/to/FNS-3.8.0-Android-Preview.apk`.
The build checks both the baseline Rust files (allowing only FNS's own package
version bump in Cargo.toml and Cargo.lock) and the complete published APK
hash before reusing only the two native libraries. Java/resources and the
Android renderer are built from the current source, not copied from the old APK.

For a separate 3.1 preview, set `FNS_ANDROID_GLASS_PREVIEW=1` before
both builds, set `FNS_TEST_PACKAGE=org.fnsvault.fns.glasspreview`, and pass
`--package "$FNS_TEST_PACKAGE"` to `verify_apk.py`. Use the same signed APK
in the next step. This package does not replace an earlier preview or read
its data. Check the version and JNI hooks with
`python3 tools/verify_android.py FNS-Glass-Preview.apk --glass-preview`.

The public 3.1 build uses a different signing key and a separate app ID.
Use `FNS_ANDROID_PUBLIC_GLASS_PREVIEW=1` instead of the flag above, set
`FNS_TEST_PACKAGE=org.fnsvault.fns.publicglasspreview`, and verify with
`python3 tools/verify_android.py FNS-Public-Glass-Preview.apk --public-glass-preview`.
Do not uninstall older builds before transferring data with a workspace backup.

For host Activity and real JNI persistence checks, use API 35 Robolectric
4.14.1 and JUnit 4.13.2. Set `FNS_ROBO_DEPS` to an offline dependency
directory including `android-all-instrumented-15-robolectric-12650502-i7.jar`
and the Robolectric/JUnit transitive JARs. AndroidX Test Monitor and Espresso
Idling Resource are supplied as AARs; use the corresponding `classes.jar`
from each. Standard JDK and Android SDK environment variables apply:

```sh
FNS_ANDROID_JAVA_ONLY=1 bash tools/build_android.sh
cargo build --locked --lib --features android-jni
bash tests/android/robo_fns.sh FNS.apk target/debug target/android-apk/java-test/classes
```

No NDK is needed for the Java-only build. If you have not packaged an APK
yet, you can pass `target/android-apk/java-test/resources.apk` to the JVM
runner instead. That does not test the installed APK or its signatures.

The runner checks launcher, packaged resources and offline WebView setup,
Rust JNI persistence, the SAF handoff and a simulated content provider,
alarms/notifications, keyboard and cutout insets, workspace restart,
queue backpressure, browser controls down to 240 dp, 2× text, note drafts,
JPEG transfer, theme contrast and offline voice selection. It also checks
the glass bridge, private wallpaper flags and disabled fallback on API 35.
The runner detects the application ID from the tested APK with aapt2.
Set `FNS_TEST_PACKAGE` to make an unexpected application ID a hard error.
For a smaller compatibility pass, set `FNS_ROBO_API` to 24, 28, 33 or 34
for one run, with the matching instrumented Android dependency in
`FNS_ROBO_DEPS`. The default 35 runs the full suite. Each compatibility
pass checks native startup, six glass transitions and the browser route;
API 28+ additionally opens the embedded tab using a JVM WebView shadow.
These are JVM tests, not a hardware or Android compositor test.

On a physical Android 14+ device, check wallpaper and optional blur with
glass on and off, battery saver, split screen, rotation and a cold restart.
The browser should remain opaque. Android 7–13 must keep in-app glass
without requesting the system wallpaper, as these releases cannot opt out
of live wallpaper touch delivery.

With Playwright for Python plus an installed Chromium, run browser and
pointer smoke checks. They use the exact bundled HTML, not Android WebView:

```sh
python3 tests/ui/mobile_renderer.py assets/index.html assets/fonts.css
cargo build --locked --example ipc_smoke
python3 tests/ui/cross_device.py . target/debug/examples/ipc_smoke
```

The cross-device test also needs `python-docx`, `python-pptx`, `pypdf`, and
Poppler `pdftotext` for opening generated files. Set `CHROMIUM` to an explicit
test browser path when not using a Playwright-managed browser. The fixture
uses local temporary files, no real sync service or user's data.
# Android 3.9.2 hotfix

Build with `FNS_ANDROID_PHONE_HOTFIX=parallel` for the independently signed
`org.fnsvault.fns.public392phonepreview` APK. It installs next to 3.9.1.
Only `FNS_ANDROID_PHONE_HOTFIX=in-place`, with the original 3.9.1 signing
certificate verified by the build, produces an update for that installation.
Both variants rebuild the native library; do not reuse the 3.8.0 core.

```sh
python3 tools/verify_android.py FNS-3.9.2-Android-Hotfix.apk --phone-hotfix parallel
```
