// GTK 3 and WebKitGTK 4.1 desktop host. Small C ABI bindings keep the build
// independent of bindgen and the GTK development SDK. All pointers and GTK
// callbacks are confined to the GTK main thread.
use crate::desktop_window::{Close, attempt, desktop_status, fit, glass_status};
use crate::linux_palette::Palette;
use crate::{Action, App, HTML, ICON};
use std::cell::{Cell, RefCell};
use std::ffi::{CStr, CString, OsStr, c_char, c_double, c_int, c_uint, c_ulong, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::PathBuf;
use std::ptr::{null, null_mut};
use std::rc::Rc;
use std::time::{Duration, Instant};

type Ptr = *mut c_void;
type Callback = unsafe extern "C" fn();
const HOME: &CStr = c"fns://app/";

#[cfg(test)]
#[path = "linux_media_test.rs"]
mod media_test;

#[repr(C)]
struct Rgba {
    red: c_double,
    green: c_double,
    blue: c_double,
    alpha: c_double,
}

#[repr(C)]
#[derive(Default)]
struct Rectangle {
    x: c_int,
    y: c_int,
    width: c_int,
    height: c_int,
}

#[link(name = "libgtk-3.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gtk_init_check(argc: *mut c_int, argv: *mut *mut *mut c_char) -> c_int;
    fn gtk_main();
    fn gtk_main_quit();
    fn gtk_window_new(kind: c_int) -> Ptr;
    fn gtk_window_set_title(window: Ptr, title: *const c_char);
    fn gtk_window_set_default_size(window: Ptr, w: c_int, h: c_int);
    fn gtk_window_set_keep_above(window: Ptr, setting: c_int);
    fn gtk_window_set_icon(window: Ptr, icon: Ptr);
    fn gtk_window_is_active(window: Ptr) -> c_int;
    fn gtk_widget_set_size_request(widget: Ptr, w: c_int, h: c_int);
    fn gtk_widget_set_opacity(widget: Ptr, opacity: c_double);
    fn gtk_widget_set_app_paintable(widget: Ptr, enabled: c_int);
    fn gtk_widget_get_screen(widget: Ptr) -> Ptr;
    fn gtk_widget_get_visual(widget: Ptr) -> Ptr;
    pub(crate) fn gtk_settings_get_for_screen(screen: Ptr) -> Ptr;
    fn gtk_widget_set_visual(widget: Ptr, visual: Ptr);
    fn gtk_widget_show_all(widget: Ptr);
    fn gtk_widget_destroy(widget: Ptr);
    fn gtk_container_add(container: Ptr, widget: Ptr);
    fn gtk_message_dialog_new(
        parent: Ptr,
        flags: c_int,
        kind: c_int,
        buttons: c_int,
        format: *const c_char,
        ...
    ) -> Ptr;
    fn gtk_dialog_run(dialog: Ptr) -> c_int;
    fn gtk_dialog_add_button(dialog: Ptr, text: *const c_char, response: c_int) -> Ptr;
    fn gtk_file_chooser_native_new(
        title: *const c_char,
        parent: Ptr,
        action: c_int,
        accept: *const c_char,
        cancel: *const c_char,
    ) -> Ptr;
    fn gtk_file_chooser_set_current_name(chooser: Ptr, name: *const c_char);
    fn gtk_file_chooser_set_do_overwrite_confirmation(chooser: Ptr, enabled: c_int);
    fn gtk_file_chooser_get_filename(chooser: Ptr) -> *mut c_char;
    fn gtk_file_chooser_add_filter(chooser: Ptr, filter: Ptr);
    fn gtk_file_filter_new() -> Ptr;
    fn gtk_file_filter_set_name(filter: Ptr, name: *const c_char);
    fn gtk_file_filter_add_pattern(filter: Ptr, pattern: *const c_char);
    fn gtk_file_filter_add_mime_type(filter: Ptr, mime: *const c_char);
    fn gtk_native_dialog_set_modal(dialog: Ptr, modal: c_int);
    fn gtk_native_dialog_show(dialog: Ptr);
    fn gtk_native_dialog_destroy(dialog: Ptr);
}
#[link(name = "libsoup-3.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn soup_message_headers_new(kind: c_int) -> Ptr;
    fn soup_message_headers_get_one(headers: Ptr, name: *const c_char) -> *const c_char;
    fn soup_message_headers_append(headers: Ptr, name: *const c_char, value: *const c_char);
}
#[link(name = "libgdk-3.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gdk_screen_get_rgba_visual(screen: Ptr) -> Ptr;
    fn gdk_screen_is_composited(screen: Ptr) -> c_int;
    fn gdk_screen_get_display(screen: Ptr) -> Ptr;
    fn gdk_display_get_primary_monitor(display: Ptr) -> Ptr;
    fn gdk_display_get_monitor(display: Ptr, index: c_int) -> Ptr;
    fn gdk_monitor_get_workarea(monitor: Ptr, area: *mut Rectangle);
}
#[link(
    name = "libgdk_pixbuf-2.0.so.0",
    kind = "dylib",
    modifiers = "+verbatim"
)]
unsafe extern "C" {
    fn gdk_pixbuf_new_from_stream(stream: Ptr, cancellable: Ptr, error: *mut Ptr) -> Ptr;
}
#[link(name = "libgio-2.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn g_memory_input_stream_new_from_data(
        data: *const c_void,
        len: isize,
        destroy: Option<Callback>,
    ) -> Ptr;
    fn g_memory_input_stream_new_from_bytes(bytes:Ptr)->Ptr;
    fn g_io_error_quark() -> c_uint;
    fn g_app_info_launch_default_for_uri(
        uri: *const c_char,
        context: Ptr,
        error: *mut Ptr,
    ) -> c_int;
}
#[link(name = "libgobject-2.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn g_signal_connect_data(
        object: Ptr,
        signal: *const c_char,
        cb: Callback,
        data: Ptr,
        destroy: Option<unsafe extern "C" fn(Ptr, Ptr)>,
        flags: c_uint,
    ) -> c_ulong;
    fn g_signal_handler_disconnect(object: Ptr, handler: c_ulong);
    fn g_object_ref(object: Ptr) -> Ptr;
    fn g_object_get(object: Ptr, property: *const c_char, ...);
    fn g_object_ref_sink(object: Ptr) -> Ptr;
    fn g_object_unref(object: Ptr);
}
#[link(name = "libglib-2.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn g_bytes_new(data:*const c_void,size:usize)->Ptr;
    fn g_bytes_unref(bytes:Ptr);
    fn g_free(p: Ptr);
    fn g_error_new_literal(domain: c_uint, code: c_int, message: *const c_char) -> Ptr;
    fn g_error_free(p: Ptr);
    fn g_timeout_add(ms: c_uint, cb: unsafe extern "C" fn(Ptr) -> c_int, data: Ptr) -> c_uint;
    fn g_source_remove(id: c_uint) -> c_int;
    fn g_spawn_async(
        directory: *const c_char,
        argv: *const *const c_char,
        env: *const *const c_char,
        flags: c_uint,
        setup: Option<unsafe extern "C" fn(Ptr)>,
        data: Ptr,
        pid: *mut c_int,
        error: *mut Ptr,
    ) -> c_int;
}
#[link(
    name = "libwebkit2gtk-4.1.so.0",
    kind = "dylib",
    modifiers = "+verbatim"
)]
unsafe extern "C" {
    fn webkit_web_context_new_ephemeral() -> Ptr;
    fn webkit_web_context_get_security_manager(context: Ptr) -> Ptr;
    fn webkit_security_manager_register_uri_scheme_as_secure(manager: Ptr, scheme: *const c_char);
    fn webkit_web_context_register_uri_scheme(
        context: Ptr,
        scheme: *const c_char,
        cb: unsafe extern "C" fn(Ptr, Ptr),
        data: Ptr,
        destroy: Option<unsafe extern "C" fn(Ptr)>,
    );
    fn webkit_uri_scheme_request_get_http_method(req: Ptr)->*const c_char;
    fn webkit_uri_scheme_request_get_http_headers(req: Ptr) -> Ptr;
    fn webkit_uri_scheme_request_get_uri(req: Ptr) -> *const c_char;
    fn webkit_uri_scheme_request_finish(req: Ptr, stream: Ptr, len: i64, mime: *const c_char);
    fn webkit_uri_scheme_request_finish_with_response(req: Ptr, response: Ptr);
    fn webkit_uri_scheme_response_new(stream: Ptr, len: i64) -> Ptr;
    fn webkit_uri_scheme_response_set_content_type(response: Ptr, mime: *const c_char);
    fn webkit_uri_scheme_response_set_status(response: Ptr, status: c_uint, reason: *const c_char);
    fn webkit_uri_scheme_response_set_http_headers(response: Ptr, headers: Ptr);
    fn webkit_uri_scheme_request_finish_error(req: Ptr, error: Ptr);
    fn webkit_web_view_new_with_context(context: Ptr) -> Ptr;
    fn webkit_web_view_get_user_content_manager(view: Ptr) -> Ptr;
    fn webkit_web_view_get_uri(view: Ptr) -> *const c_char;
    fn webkit_web_view_load_uri(view: Ptr, uri: *const c_char);
    fn webkit_web_view_set_background_color(view: Ptr, color: *const Rgba);
    fn webkit_user_content_manager_register_script_message_handler(
        manager: Ptr,
        name: *const c_char,
    ) -> c_int;
    fn webkit_user_content_manager_unregister_script_message_handler(
        manager: Ptr,
        name: *const c_char,
    );
    fn webkit_permission_request_deny(request: Ptr);
    fn webkit_javascript_result_get_js_value(result: Ptr) -> Ptr;
    fn webkit_web_view_evaluate_javascript(
        view: Ptr,
        script: *const c_char,
        len: isize,
        world: *const c_char,
        source: *const c_char,
        cancellable: Ptr,
        cb: Option<unsafe extern "C" fn(Ptr, Ptr, Ptr)>,
        data: Ptr,
    );
    fn webkit_web_view_evaluate_javascript_finish(view: Ptr, result: Ptr, error: *mut Ptr) -> Ptr;
    fn webkit_navigation_policy_decision_get_navigation_action(decision: Ptr) -> Ptr;
    fn webkit_navigation_action_get_request(action: Ptr) -> Ptr;
    fn webkit_uri_request_get_uri(req: Ptr) -> *const c_char;
    fn webkit_policy_decision_ignore(policy: Ptr);
    fn webkit_download_cancel(download: Ptr);
}
#[link(
    name = "libjavascriptcoregtk-4.1.so.0",
    kind = "dylib",
    modifiers = "+verbatim"
)]
unsafe extern "C" {
    fn jsc_value_is_string(value: Ptr) -> c_int;
    fn jsc_value_to_string(value: Ptr) -> *mut c_char;
}

struct Host {
    app: RefCell<App>,
    window: Ptr,
    view: Ptr,
    closing: Cell<Option<Instant>>,
    alpha: Cell<bool>,
    desktop_blocked: Cell<bool>,
    alive: Cell<bool>,
    home_requested: Cell<bool>,
    process_failed: Cell<bool>,
    confirmation_open: Cell<bool>,
    browser: RefCell<Option<BrowserLaunch>>,
    dialog: Cell<Ptr>,
}

struct BrowserLaunch {
    palette: Rc<Cell<Option<Palette>>>,
    deadline: Instant,
}

impl BrowserLaunch {
    fn poll(&self, now: Instant) -> Option<Palette> {
        self.palette
            .get()
            .or_else(|| (now >= self.deadline).then(Palette::default))
    }
}

#[test]
fn delayed_gtk_palette_reply_cannot_affect_a_new_browser_request() {
    let deadline = Instant::now() + Duration::from_secs(1);
    let request = BrowserLaunch {
        palette: Rc::default(),
        deadline,
    };
    let late_callback = request.palette.clone();
    assert_eq!(request.poll(deadline - Duration::from_millis(1)), None);
    assert_eq!(request.poll(deadline), Some(Palette::default()));
    drop(request);
    let fresh = BrowserLaunch {
        palette: Rc::default(),
        deadline,
    };
    let palette = Palette::parse(b"#222222#eeeeee#003399").unwrap();
    late_callback.set(Some(palette));
    assert_eq!(fresh.poll(deadline - Duration::from_millis(1)), None);
    fresh.palette.set(Some(palette));
    assert_eq!(
        fresh.poll(deadline - Duration::from_millis(1)),
        Some(palette)
    );
}
struct SaveDialog {
    host: *const Host,
    id: u64,
    bytes: Vec<u8>,
}

unsafe fn size_for_work_area(window: Ptr, screen: Ptr) {
    unsafe {
        let display = gdk_screen_get_display(screen);
        let mut monitor = gdk_display_get_primary_monitor(display);
        if monitor.is_null() {
            monitor = gdk_display_get_monitor(display, 0);
        }
        let mut area = Rectangle::default();
        if !monitor.is_null() {
            gdk_monitor_get_workarea(monitor, &mut area);
        }
        // GDK uses logical pixels already. Leave room for server decorations
        // and avoid a minimum larger than the usable laptop screen.
        let w = if area.width > 32 {
            area.width - 32
        } else {
            1440
        };
        let h = if area.height > 64 {
            area.height - 64
        } else {
            920
        };
        gtk_window_set_default_size(window, fit(1440, w, 96), fit(920, h, 96));
        gtk_widget_set_size_request(window, fit(900, w, 96), fit(600, h, 96));
    }
}

pub(crate) unsafe fn high_contrast(settings: Ptr) -> bool {
    if settings.is_null() {
        return false;
    }
    let mut name: *mut c_char = null_mut();
    unsafe {
        g_object_get(
            settings,
            c"gtk-theme-name".as_ptr(),
            &mut name,
            null::<c_char>(),
        );
        if name.is_null() {
            return false;
        }
        let theme = CStr::from_ptr(name).to_string_lossy().to_ascii_lowercase();
        g_free(name.cast());
        theme.contains("highcontrast") || theme.contains("high-contrast")
    }
}

unsafe fn apply_surface(window: Ptr, view: Ptr, desktop_blocked: bool) -> bool {
    unsafe {
        let screen = gtk_widget_get_screen(window);
        let visual = gdk_screen_get_rgba_visual(screen);
        let clear = !crate::desktop_window::OPAQUE_BOARD_SURFACE
            && !desktop_blocked
            && !visual.is_null()
            && gtk_widget_get_visual(window) == visual
            && gdk_screen_is_composited(screen) != 0
            && !high_contrast(gtk_settings_get_for_screen(screen));
        // Keep legacy background sliders functional on composited desktops.
        // If a compositor stops, never expose black/uninitialised pixels.
        let color = if clear {
            Rgba {
                red: 0.,
                green: 0.,
                blue: 0.,
                alpha: 0.,
            }
        } else {
            gtk_widget_set_opacity(window, 1.);
            Rgba {
                red: 22. / 255.,
                green: 24. / 255.,
                blue: 30. / 255.,
                alpha: 1.,
            }
        };
        webkit_web_view_set_background_color(view, &color);
        clear
    }
}

unsafe extern "C" fn composited_changed(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Host>() };
    if h.alive.get() {
        let alpha = unsafe { apply_surface(h.window, h.view, h.desktop_blocked.get()) };
        if h.alpha.replace(alpha) != alpha {
            unsafe { evaluate(h, &crate::event("glassChanged")) };
        }
    }
}
unsafe extern "C" fn theme_changed(_: Ptr, _: Ptr, data: Ptr) {
    unsafe { composited_changed(null_mut(), data) };
}

// Only the embedded document and exact opaque asset URLs are served.
// Neither the working directory nor a renderer-supplied filename is consulted.
struct AppResources {
    binary: crate::canvas::binary::BinaryAssets,
    note_media: crate::note_media::MediaStore,
}

unsafe extern "C" fn drop_app_resources(data: Ptr) {
    unsafe { drop(Box::from_raw(data.cast::<AppResources>())) }
}
unsafe extern "C" fn resource(req: Ptr, data: Ptr) {
    unsafe {
        let uri=webkit_uri_scheme_request_get_uri(req);
        if equals_home(uri) {
            let html=crate::modules::document(HTML);
            let stream = g_memory_input_stream_new_from_data(
                html.as_ptr().cast(),
                html.len() as isize,
                None,
            );
            webkit_uri_scheme_request_finish(req, stream, html.len() as i64, c"text/html".as_ptr());
            g_object_unref(stream);
        } else {
            let method=webkit_uri_scheme_request_get_http_method(req);
            if !uri.is_null() && !data.is_null() && !method.is_null() && CStr::from_ptr(method)==c"GET"
                && let Some(path)=CStr::from_ptr(uri).to_str().ok().and_then(|v|v.strip_prefix("fns://app/"))
            {
                let resources = &*data.cast::<AppResources>();
                if let Some(bytes) = resources.binary.image(path) {
                    let b=g_bytes_new(bytes.as_ptr().cast(),bytes.len());let stream=g_memory_input_stream_new_from_bytes(b);g_bytes_unref(b);
                    webkit_uri_scheme_request_finish(req,stream,bytes.len() as i64,c"image/png".as_ptr());g_object_unref(stream);return
                }
                if let Some(media) = resources.note_media.open(path)
                    && serve_note_media(req, media)
                {
                    return;
                }
            }
            // G_IO_ERROR_NOT_FOUND
            let err = g_error_new_literal(g_io_error_quark(), 1, c"Unknown FNS resource".as_ptr());
            webkit_uri_scheme_request_finish_error(req, err);
            g_error_free(err);
        }
    }
}

unsafe fn serve_note_media(req: Ptr, media: crate::note_media::Media) -> bool {
    unsafe {
        let all = webkit_uri_scheme_request_get_http_headers(req);
        let range = if all.is_null() { null() } else { soup_message_headers_get_one(all, c"Range".as_ptr()) };
        let range = (!range.is_null()).then(|| CStr::from_ptr(range).to_str().unwrap_or(""));
        let len = media.len;
        let mime = if media.mime == "video/mp4" { c"video/mp4" } else { c"video/webm" };
        let (bytes, status, content_range) = match crate::note_media::ByteSpan::parse(range, len) {
            Some(span) => {
                let Some(bytes) = media.read(span) else { return false };
                if span.partial {
                    (bytes, 206, Some(span.content_range(len)))
                } else {
                    (bytes, 200, None)
                }
            }
            None => (Vec::new(), 416, Some(format!("bytes */{len}"))),
        };
        let b = g_bytes_new(bytes.as_ptr().cast(), bytes.len());
        let stream = g_memory_input_stream_new_from_bytes(b);
        g_bytes_unref(b);
        let response = webkit_uri_scheme_response_new(stream, bytes.len() as i64);
        g_object_unref(stream);
        webkit_uri_scheme_response_set_status(response, status, null());
        webkit_uri_scheme_response_set_content_type(response, mime.as_ptr());
        // SOUP_MESSAGE_HEADERS_RESPONSE = 1. WebKit takes full ownership.
        let headers = soup_message_headers_new(1);
        soup_message_headers_append(headers, c"Accept-Ranges".as_ptr(), c"bytes".as_ptr());
        soup_message_headers_append(headers, c"Cache-Control".as_ptr(), c"no-store".as_ptr());
        soup_message_headers_append(headers, c"X-Content-Type-Options".as_ptr(), c"nosniff".as_ptr());
        if let Some(content_range) = content_range
            && let Ok(value) = CString::new(content_range)
        {
            soup_message_headers_append(headers, c"Content-Range".as_ptr(), value.as_ptr());
        }
        webkit_uri_scheme_response_set_http_headers(response, headers);
        webkit_uri_scheme_request_finish_with_response(req, response);
        g_object_unref(response);
        true
    }
}

unsafe fn equals_home(uri: *const c_char) -> bool {
    !uri.is_null() && unsafe { CStr::from_ptr(uri) } == HOME
}
unsafe fn evaluate(h: &Host, js: &str) {
    if !h.alive.get() || !unsafe { equals_home(webkit_web_view_get_uri(h.view)) } {
        return;
    }
    unsafe {
        webkit_web_view_evaluate_javascript(
            h.view,
            js.as_ptr().cast(),
            js.len() as isize,
            null(),
            HOME.as_ptr(),
            null_mut(),
            None,
            null_mut(),
        );
    }
}

unsafe extern "C" fn decide(_: Ptr, decision: Ptr, kind: c_int, data: Ptr) -> c_int {
    unsafe {
        // NAVIGATION_ACTION=0, NEW_WINDOW_ACTION=1, RESPONSE=2
        if kind == 2 {
            return 0;
        }
        // Never allow a reload to discard edits or replace a running bridge.
        // This document is a single-page app just like the Windows host.
        let host = &*data.cast::<Host>();
        if kind == 0 && !host.home_requested.get() {
            let action = webkit_navigation_policy_decision_get_navigation_action(decision);
            if !action.is_null()
                && let request = webkit_navigation_action_get_request(action)
                && !request.is_null()
                && equals_home(webkit_uri_request_get_uri(request))
            {
                host.home_requested.set(true);
                return 0;
            }
        }
        webkit_policy_decision_ignore(decision);
        1
    }
}
unsafe extern "C" fn no_download(_: Ptr, download: Ptr, _: Ptr) {
    unsafe {
        webkit_download_cancel(download);
    }
}

unsafe extern "C" fn received(_: Ptr, result: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Host>() };
    if !h.alive.get() || !unsafe { equals_home(webkit_web_view_get_uri(h.view)) } {
        return;
    }
    let val = unsafe { webkit_javascript_result_get_js_value(result) };
    if val.is_null() || unsafe { jsc_value_is_string(val) } == 0 {
        return;
    }
    let text = unsafe { jsc_value_to_string(val) };
    if text.is_null() {
        return;
    }
    let action = unsafe { CStr::from_ptr(text) }
        .to_str()
        .ok()
        .map_or(Action::None, |s| h.app.borrow_mut().receive(s));
    unsafe {
        g_free(text.cast());
    }
    unsafe { handle(h, action) };
}

// Query only the local workspace view, never the child's website. The
// callback owns a single Rc, not a pointer into Host. A late reply after
// timeout or shutdown cannot launch a second child or access a dead window.
unsafe extern "C" fn palette_reply(view: Ptr, result: Ptr, data: Ptr) {
    unsafe {
        let output = Rc::from_raw(data.cast::<Cell<Option<Palette>>>());
        let value = webkit_web_view_evaluate_javascript_finish(view, result, null_mut());
        let mut palette = None;
        if !value.is_null() {
            if jsc_value_is_string(value) != 0 {
                let raw = jsc_value_to_string(value);
                if !raw.is_null() {
                    palette = Palette::parse(CStr::from_ptr(raw).to_bytes());
                    g_free(raw.cast());
                }
            }
            g_object_unref(value);
        }
        output.set(Some(palette.unwrap_or_default()));
    }
}

unsafe fn open_browser(h: &Host) {
    if h.browser.borrow().is_some() || !unsafe { equals_home(webkit_web_view_get_uri(h.view)) } {
        return;
    }
    let request = BrowserLaunch {
        deadline: Instant::now() + Duration::from_millis(650),
        palette: Rc::default(),
    };
    let data = Rc::into_raw(request.palette.clone()).cast_mut().cast();
    h.browser.replace(Some(request));
    let script = c"window.fnsDesign?.browserPalette?.().join('').slice(0,22)";
    unsafe {
        webkit_web_view_evaluate_javascript(
            h.view,
            script.as_ptr(),
            -1,
            null(),
            HOME.as_ptr(),
            null_mut(),
            Some(palette_reply),
            data,
        );
    }
}

unsafe fn launch_ready_browser(h: &Host) {
    if h.closing.get().is_some() || !h.alive.get() {
        h.browser.replace(None);
        return;
    }
    let ready = h
        .browser
        .borrow()
        .as_ref()
        .and_then(|req| req.poll(Instant::now()));
    let Some(palette) = ready else { return };
    h.browser.replace(None);
    // GLib reaps the child, closes inherited descriptors, and does not
    // require Rust std::process's optional glibc 2.39 symbols. No shell,
    // path search, note data or URLs. Only three fixed RGB values.
    let colors = palette.argument();
    let args = [
        c"/proc/self/exe".as_ptr(),
        c"--browser".as_ptr(),
        colors.as_ptr(),
        null(),
    ];
    unsafe {
        if g_spawn_async(
            null(),
            args.as_ptr(),
            null(),
            0,
            None,
            null_mut(),
            null_mut(),
            null_mut(),
        ) == 0
        {
            evaluate(h, "window.alert('Не удалось открыть браузер FNS.');");
        }
    }
}

unsafe fn handle(h: &Host, act: Action) {
    match act {
        Action::None => {}
        Action::Eval(js) => unsafe { evaluate(h, &js) },
        Action::Top(value) => unsafe { gtk_window_set_keep_above(h.window, value.into()) },
        Action::Opacity(value) => {
            if h.alpha.get() && value.is_finite() {
                unsafe {
                    gtk_widget_set_opacity(h.window, value.clamp(0.12, 1.0));
                }
            }
        }
        Action::Glass {
            id,
            enabled,
            blur,
            desktop,
        } => {
            // GTK's composited alpha is not Desktop Acrylic. Revoke any
            // previous alpha, including after a display or theme change.
            let _ = blur;
            if h.desktop_blocked.replace(desktop) != desktop {
                h.alpha
                    .set(unsafe { apply_surface(h.window, h.view, desktop) });
            }
            let status = if desktop {
                desktop_status(false)
            } else {
                glass_status(enabled, h.alpha.get())
            };
            h.app.borrow_mut().platform_result(id, Ok(status));
        }
        Action::Close => unsafe { gtk_widget_destroy(h.window) },
        Action::CancelClose => h.closing.set(None),
        Action::OpenFontCatalog => unsafe {
            let _ = g_app_info_launch_default_for_uri(
                c"https://fonts.google.com/".as_ptr(),
                null_mut(),
                null_mut(),
            );
        },
        Action::ListSystemFonts { id } => h
            .app
            .borrow_mut()
            .platform_result(id, Ok(serde_json::json!([]))),
        Action::OpenCreatorTwitch => unsafe {
            let _ = g_app_info_launch_default_for_uri(
                c"https://www.twitch.tv/cfufix_ktf".as_ptr(),
                null_mut(),
                null_mut(),
            );
        },
        Action::Autostart { id, change } => {
            let result = crate::autostart::request(change);
            h.app.borrow_mut().platform_result(id, result);
        }
        Action::Speak { id, text, locale } => {
            drop((text, locale)); // Desktop local speech is selected in its WebView.
            h.app
                .borrow_mut()
                .platform_result(id, Ok(serde_json::Value::Bool(false)));
        }
        Action::OpenBrowser if h.closing.get().is_none() => unsafe { open_browser(h) },
        Action::OpenBrowser => {}
        Action::ReadBrowserPhoto { id } => {
            h.app
                .borrow_mut()
                .platform_result(id, Ok(serde_json::Value::Null));
        }
        Action::OpenExactAlarmSettings => {}
        Action::PickCanvasProject { id, request, generation } => unsafe { new_open_dialog(h, id, OpenPurpose::CanvasProject(request, generation)) },
        Action::PickNoteVideo { id } => unsafe { new_note_video_dialog(h, id) },
        Action::Reminders { id, alarms } => {
            drop(alarms); // Desktop reminders are delivered by the open window.
            h.app.borrow_mut().reminders_result(
                id,
                Ok(serde_json::json!({"available": false, "exact": false})),
            );
        }

        Action::Export { id, name, bytes } => unsafe { new_save_dialog(h, id, name, bytes) },
    }
}

unsafe fn new_save_dialog(h: &Host, id: u64, name: String, bytes: Vec<u8>) {
    if !h.alive.get() || !h.dialog.get().is_null() {
        h.app.borrow_mut().export_to(id, None, bytes);
        return;
    }
    unsafe {
        let d = gtk_file_chooser_native_new(c"FNS".as_ptr(), h.window, 1, null(), null());
        if d.is_null() {
            h.app.borrow_mut().export_to(id, None, bytes);
            return;
        }
        if name.ends_with(".ora") {
            add_ora_filter(d);
        }
        let name = CString::new(name).unwrap_or_else(|_| c"board.fns.json".to_owned());
        gtk_file_chooser_set_current_name(d, name.as_ptr());
        gtk_file_chooser_set_do_overwrite_confirmation(d, 1);
        gtk_native_dialog_set_modal(d, 1);
        let payload = Box::into_raw(Box::new(SaveDialog { host: h, id, bytes })).cast();
        g_signal_connect_data(
            d,
            c"response".as_ptr(),
            cb!(save_response),
            payload,
            Some(drop_save_dialog),
            0,
        );
        h.dialog.set(d);
        gtk_native_dialog_show(d);
    }
}
unsafe extern "C" fn drop_save_dialog(data: Ptr, _: Ptr) {
    drop(unsafe { Box::from_raw(data.cast::<SaveDialog>()) });
}
unsafe extern "C" fn save_response(d: Ptr, response: c_int, data: Ptr) {
    let s = unsafe { &mut *data.cast::<SaveDialog>() };
    let h = unsafe { &*s.host };
    let filename = if response == -3 {
        unsafe { gtk_file_chooser_get_filename(d) }
    } else {
        null_mut()
    };
    let path = if filename.is_null() {
        None
    } else {
        let path = PathBuf::from(OsStr::from_bytes(
            unsafe { CStr::from_ptr(filename) }.to_bytes(),
        ));
        unsafe {
            g_free(filename.cast());
        }
        Some(path)
    };
    h.app
        .borrow_mut()
        .export_to(s.id, path, std::mem::take(&mut s.bytes));
    h.dialog.set(null_mut());
    unsafe {
        gtk_native_dialog_destroy(d);
        g_object_unref(d);
    }
}

enum OpenPurpose {
    NoteVideo,
    CanvasProject(crate::canvas::project::Request, u64),
}
impl OpenPurpose {
    fn deliver(&self, h: &Host, id: u64, path: Option<PathBuf>) {
        let mut app = h.app.borrow_mut();
        match self {
            Self::NoteVideo => app.note_video_from(id, path),
            Self::CanvasProject(request, generation) => app.canvas_project_from(id, request.clone(), *generation, path),
        }
    }
}

struct OpenDialog {
    host: *const Host,
    id: u64,
    purpose: OpenPurpose,
}

unsafe fn add_ora_filter(d: Ptr) {
    unsafe {
        let filter = gtk_file_filter_new();
        gtk_file_filter_set_name(filter, c"OpenRaster (*.ora)".as_ptr());
        gtk_file_filter_add_pattern(filter, c"*.[oO][rR][aA]".as_ptr());
        gtk_file_chooser_add_filter(d, filter);
    }
}

unsafe fn new_note_video_dialog(h: &Host, id: u64) {
    unsafe { new_open_dialog(h, id, OpenPurpose::NoteVideo) }
}

unsafe fn new_open_dialog(h: &Host, id: u64, purpose: OpenPurpose) {
    if !h.alive.get() || !h.dialog.get().is_null() || h.closing.get().is_some() {
        purpose.deliver(h, id, None);
        return;
    }
    unsafe {
        let title = match &purpose {
            OpenPurpose::NoteVideo => c"Выбрать видео для заметки",
            OpenPurpose::CanvasProject(..) => c"Проект FLS: открыть OpenRaster",
        };
        let d = gtk_file_chooser_native_new(title.as_ptr(), h.window, 0, null(), null());
        if d.is_null() {
            purpose.deliver(h, id, None);
            return;
        }
        match &purpose {
            OpenPurpose::NoteVideo => {
                let filter = gtk_file_filter_new();
                gtk_file_filter_set_name(filter, c"Видео MP4 и WebM".as_ptr());
                gtk_file_filter_add_mime_type(filter, c"video/mp4".as_ptr());
                gtk_file_filter_add_mime_type(filter, c"video/webm".as_ptr());
                gtk_file_chooser_add_filter(d, filter);
            }
            OpenPurpose::CanvasProject(..) => add_ora_filter(d),
        }
        gtk_native_dialog_set_modal(d, 1);
        let payload = Box::into_raw(Box::new(OpenDialog { host: h, id, purpose })).cast();
        g_signal_connect_data(d, c"response".as_ptr(), cb!(open_response), payload, Some(drop_open_dialog), 0);
        h.dialog.set(d);
        gtk_native_dialog_show(d);
    }
}

unsafe extern "C" fn drop_open_dialog(data: Ptr, _: Ptr) {
    drop(unsafe { Box::from_raw(data.cast::<OpenDialog>()) });
}

unsafe extern "C" fn open_response(d: Ptr, response: c_int, data: Ptr) {
    unsafe {
        let params = &*data.cast::<OpenDialog>();
        let h = &*params.host;
        let filename = if response == -3 { gtk_file_chooser_get_filename(d) } else { null_mut() };
        let path = if filename.is_null() {
            None
        } else {
            let path = PathBuf::from(OsStr::from_bytes(CStr::from_ptr(filename).to_bytes()));
            g_free(filename.cast());
            Some(path)
        };
        params.purpose.deliver(h, params.id, path);
        h.dialog.set(null_mut());
        gtk_native_dialog_destroy(d);
        g_object_unref(d);
    }
}

unsafe extern "C" fn deny_permission(_: Ptr, request: Ptr, _: Ptr) -> c_int {
    unsafe {
        webkit_permission_request_deny(request);
    }
    1
}
unsafe extern "C" fn web_process_failed(_: Ptr, _: c_int, data: Ptr) {
    let h = unsafe { &*data.cast::<Host>() };
    h.process_failed.set(true);
    unsafe {
        gtk_widget_destroy(h.window);
    }
}
unsafe extern "C" fn delete_event(_: Ptr, _: Ptr, data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Host>() };
    if !h.app.borrow().is_ready() {
        return 0;
    }
    let now = Instant::now();
    match attempt(h.closing.get(), now) {
        Close::RequestSave => {
            h.closing.set(Some(now));
            unsafe { evaluate(h, &crate::event("close")) };
            return 1;
        }
        Close::Wait => return 1,
        Close::Confirm => {}
    }
    if h.confirmation_open.replace(true) {
        return 1;
    }
    // A renderer that has stopped responding must not trap the user in an
    // unclosable window. Give the app normal time to flush first; only the
    // user's explicit confirmation can bypass an unfinished flush.
    let response = unsafe {
        let d = gtk_message_dialog_new(
            h.window,
            3,
            1,
            0,
            c"Закрыть FNS принудительно? Несохранённые изменения могут быть потеряны.".as_ptr(),
        );
        g_object_ref_sink(d);
        gtk_dialog_add_button(d, c"Отмена".as_ptr(), -6);
        gtk_dialog_add_button(d, c"Закрыть".as_ptr(), -3);
        let response = gtk_dialog_run(d);
        gtk_widget_destroy(d);
        g_object_unref(d);
        response
    };
    h.confirmation_open.set(false);
    if h.alive.get() && response == -3 {
        0
    } else {
        h.closing.set(None);
        1
    }
}
unsafe extern "C" fn active_changed(_: Ptr, _: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Host>() };
    let name = if unsafe { gtk_window_is_active(h.window) } != 0 {
        "focus"
    } else {
        "blur"
    };
    unsafe {
        evaluate(h, &crate::event(name));
    }
}
unsafe extern "C" fn destroyed(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Host>() };
    h.alive.set(false);
    let dialog = h.dialog.replace(null_mut());
    unsafe {
        if !dialog.is_null() {
            gtk_native_dialog_destroy(dialog);
            g_object_unref(dialog);
        }
        gtk_main_quit();
    }
}
unsafe extern "C" fn replies(data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Host>() };
    if h.alive.get() {
        // Drain a bounded batch so a flood of replies never starves the event loop.
        for _ in 0..32 {
            let reply = h.app.borrow_mut().next_reply();
            match reply {
                Some(js) => unsafe { evaluate(h, &js) },
                None => break,
            }
        }
        for _ in 0..32 {
            if !h.alive.get() {
                break;
            }
            let action = h.app.borrow_mut().next_action();
            let Some(action) = action else {
                break;
            };
            unsafe { handle(h, action) };
        }
        unsafe { launch_ready_browser(h) };
    }
    1
}

// GCallback is a type-erased callback; every use below supplies the exact ABI
// and argument list described by the named GTK/WebKit signal.
macro_rules! cb {
    ($f:ident) => {{
        let pointer = $f as *const ();
        std::mem::transmute::<*const (), Callback>(pointer)
    }};
}
use cb;

pub fn run(app: App) -> Result<(), String> {
    unsafe {
        if gtk_init_check(null_mut(), null_mut()) == 0 {
            return Err("Не удалось открыть окно FNS: GTK не нашёл дисплей.".to_owned());
        }
        let window = gtk_window_new(0);
        gtk_window_set_title(window, c"FNS".as_ptr());
        let screen = gtk_widget_get_screen(window);
        size_for_work_area(window, screen);
        let visual = gdk_screen_get_rgba_visual(screen);
        if !crate::desktop_window::OPAQUE_BOARD_SURFACE && !visual.is_null() {
            gtk_widget_set_visual(window, visual);
            gtk_widget_set_app_paintable(window, 1);
        }
        let icon_stream =
            g_memory_input_stream_new_from_data(ICON.as_ptr().cast(), ICON.len() as isize, None);
        let icon = gdk_pixbuf_new_from_stream(icon_stream, null_mut(), null_mut());
        g_object_unref(icon_stream);
        if !icon.is_null() {
            gtk_window_set_icon(window, icon);
            g_object_unref(icon);
        }
        let resources = Box::new(AppResources { binary: app.binary.clone(), note_media: app.note_media.clone() });
        let context = webkit_web_context_new_ephemeral();
        let security = webkit_web_context_get_security_manager(context);
        webkit_security_manager_register_uri_scheme_as_secure(security, c"fns".as_ptr());
        webkit_web_context_register_uri_scheme(
            context,
            c"fns".as_ptr(),
            resource,
            Box::into_raw(resources).cast(),
            Some(drop_app_resources),
        );
        g_signal_connect_data(
            context,
            c"download-started".as_ptr(),
            cb!(no_download),
            null_mut(),
            None,
            0,
        );
        let view = webkit_web_view_new_with_context(context);
        g_object_unref(context);
        let alpha = apply_surface(window, view, false);
        gtk_container_add(window, view);
        let host = Box::new(Host {
            app: RefCell::new(app),
            window,
            view,
            closing: Cell::new(None),
            alpha: Cell::new(alpha),
            desktop_blocked: Cell::new(false),
            alive: Cell::new(true),
            home_requested: Cell::new(false),
            process_failed: Cell::new(false),
            confirmation_open: Cell::new(false),
            browser: RefCell::new(None),
            dialog: Cell::new(null_mut()),
        });
        let data = (&*host as *const Host).cast_mut().cast();
        let manager = webkit_web_view_get_user_content_manager(view);
        g_object_ref(manager);
        let handler = g_signal_connect_data(
            manager,
            c"script-message-received::fns".as_ptr(),
            cb!(received),
            data,
            None,
            0,
        );
        if webkit_user_content_manager_register_script_message_handler(manager, c"fns".as_ptr())
            == 0
        {
            g_signal_handler_disconnect(manager, handler);
            g_object_unref(manager);
            gtk_widget_destroy(window);
            return Err("FNS could not configure its WebKit message channel.".to_string());
        }
        g_signal_connect_data(view, c"decide-policy".as_ptr(), cb!(decide), data, None, 0);
        g_signal_connect_data(
            view,
            c"permission-request".as_ptr(),
            cb!(deny_permission),
            null_mut(),
            None,
            0,
        );
        g_signal_connect_data(
            view,
            c"web-process-terminated".as_ptr(),
            cb!(web_process_failed),
            data,
            None,
            0,
        );
        g_signal_connect_data(
            window,
            c"delete-event".as_ptr(),
            cb!(delete_event),
            data,
            None,
            0,
        );
        g_signal_connect_data(
            window,
            c"notify::is-active".as_ptr(),
            cb!(active_changed),
            data,
            None,
            0,
        );
        g_signal_connect_data(window, c"destroy".as_ptr(), cb!(destroyed), data, None, 0);
        // Screen and settings outlive the window; detach both callbacks
        // before releasing the Box<Host> they reference.
        let compositor = g_signal_connect_data(
            screen,
            c"composited-changed".as_ptr(),
            cb!(composited_changed),
            data,
            None,
            0,
        );
        let settings = gtk_settings_get_for_screen(screen);
        let theme = if settings.is_null() {
            0
        } else {
            g_signal_connect_data(
                settings,
                c"notify::gtk-theme-name".as_ptr(),
                cb!(theme_changed),
                data,
                None,
                0,
            )
        };
        let poll = g_timeout_add(40, replies, data);
        webkit_web_view_load_uri(view, HOME.as_ptr());
        gtk_widget_show_all(window);
        gtk_main();
        g_source_remove(poll);
        if compositor != 0 {
            g_signal_handler_disconnect(screen, compositor);
        }
        if theme != 0 {
            g_signal_handler_disconnect(settings, theme);
        }
        g_signal_handler_disconnect(manager, handler);
        webkit_user_content_manager_unregister_script_message_handler(manager, c"fns".as_ptr());
        g_object_unref(manager);
        if host.process_failed.get() {
            return Err("WebKit аварийно завершился. Откройте FNS снова; уже сохранённые доски не изменились.".into());
        }
        drop(host);
    }
    Ok(())
}

pub fn alert(message: &str) {
    eprintln!("FNS: {message}");
    unsafe {
        if gtk_init_check(null_mut(), null_mut()) == 0 {
            return;
        }
        if let Ok(msg) = CString::new(message) {
            let d = gtk_message_dialog_new(null_mut(), 1, 3, 2, c"%s".as_ptr(), msg.as_ptr());
            gtk_dialog_run(d);
            gtk_widget_destroy(d);
        }
    }
}
