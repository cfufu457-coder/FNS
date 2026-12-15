# Android QA

Run these checks from the project's root directory. Python checks only need
Python 3, the Android SDK build-tools and GNU binutils `readelf`:

```sh
python3 tests/android/verify_apk.py FNS.apk "$ANDROID_HOME/build-tools/35.0.0" \
  --abi arm64-v8a --abi x86_64 --html assets/index.html
```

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

This checks launcher, packaged resources and offline WebView setup,
Rust JNI data persistence, the SAF handoff and a simulated content provider,
and shadowed Android alarms/notifications. It is not a hardware test.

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
