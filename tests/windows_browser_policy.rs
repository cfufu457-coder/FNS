// Run the same pure URL policy cases on Linux too, without using a WebView.
#![cfg(not(windows))]
#[path = "../src/browser_url.rs"]
mod windows_browser_policy;
