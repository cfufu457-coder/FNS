//! Android uses the same workspace and bridge as the desktop executable.
//! Build the JNI interface with --lib --features android-jni. The same
//! interface is testable on a desktop JVM using the host cdylib.
#![cfg(feature = "android-jni")]

mod android_jni;
// This module keeps its desktop-only actions in the same source, so the
// desktop, Android and test harness cannot drift on JSON contracts.
#[allow(dead_code)]
mod bridge;
mod exports;
#[allow(dead_code)]
mod storage;
