// GTK 3 and WebKitGTK 4.1 desktop host. Small C ABI bindings keep the build
// independent of bindgen and the GTK development SDK. All pointers and GTK
// callbacks are confined to the GTK main thread.
use crate::{Action, App, HTML, ICON};
use std::cell::{Cell, RefCell};
use std::ffi::{CStr, CString, OsStr, c_char, c_double, c_int, c_uint, c_ulong, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::PathBuf;
use std::ptr::{null, null_mut};

type Ptr = *mut c_void;
type Callback = unsafe extern "C" fn();
const HOME: &CStr = c"fns://app/";

#[repr(C)]
struct Rgba {
    red: c_double,
    green: c_double,
    blue: c_double,
    alpha: c_double,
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
    fn gtk_native_dialog_set_modal(dialog: Ptr, modal: c_int);
    fn gtk_native_dialog_show(dialog: Ptr);
    fn gtk_native_dialog_destroy(dialog: Ptr);
}
#[link(name = "libgdk-3.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gdk_screen_get_rgba_visual(screen: Ptr) -> Ptr;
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
    fn g_object_ref_sink(object: Ptr) -> Ptr;
    fn g_object_unref(object: Ptr);
}
#[link(name = "libglib-2.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn g_free(p: Ptr);
    fn g_error_new_literal(domain: c_uint, code: c_int, message: *const c_char) -> Ptr;
    fn g_error_free(p: Ptr);
    fn g_timeout_add(ms: c_uint, cb: unsafe extern "C" fn(Ptr) -> c_int, data: Ptr) -> c_uint;
    fn g_source_remove(id: c_uint) -> c_int;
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
        destroy: Option<Callback>,
    );
    fn webkit_uri_scheme_request_get_uri(req: Ptr) -> *const c_char;
    fn webkit_uri_scheme_request_finish(req: Ptr, stream: Ptr, len: i64, mime: *const c_char);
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
        cb: Option<Callback>,
        data: Ptr,
    );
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
    closing: Cell<bool>,
    alive: Cell<bool>,
    process_failed: Cell<bool>,
    confirmation_open: Cell<bool>,
    dialog: Cell<Ptr>,
}
struct SaveDialog {
    host: *const Host,
    id: u64,
    bytes: Vec<u8>,
}

// The only resource served is the embedded application document. Security is
// independent of the process working directory or filenames supplied by page JS.
unsafe extern "C" fn resource(req: Ptr, _: Ptr) {
    unsafe {
        if equals_home(webkit_uri_scheme_request_get_uri(req)) {
            let stream = g_memory_input_stream_new_from_data(
                HTML.as_ptr().cast(),
                HTML.len() as isize,
                None,
            );
            webkit_uri_scheme_request_finish(req, stream, HTML.len() as i64, c"text/html".as_ptr());
            g_object_unref(stream);
        } else {
            // G_IO_ERROR_NOT_FOUND
            let err = g_error_new_literal(g_io_error_quark(), 1, c"Unknown FNS resource".as_ptr());
            webkit_uri_scheme_request_finish_error(req, err);
            g_error_free(err);
        }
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

unsafe extern "C" fn decide(_: Ptr, decision: Ptr, kind: c_int, _: Ptr) -> c_int {
    unsafe {
        // NAVIGATION_ACTION=0, NEW_WINDOW_ACTION=1, RESPONSE=2
        if kind == 2 {
            return 0;
        }
        if kind == 0 {
            let action = webkit_navigation_policy_decision_get_navigation_action(decision);
            let request = webkit_navigation_action_get_request(action);
            if equals_home(webkit_uri_request_get_uri(request)) {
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

unsafe fn handle(h: &Host, act: Action) {
    match act {
        Action::None => {}
        Action::Eval(js) => unsafe { evaluate(h, &js) },
        Action::Top(value) => unsafe { gtk_window_set_keep_above(h.window, value.into()) },
        Action::Opacity(value) => {
            if value.is_finite() {
                unsafe {
                    gtk_widget_set_opacity(h.window, value.clamp(0.12, 1.0));
                }
            }
        }
        Action::Close => unsafe { gtk_widget_destroy(h.window) },
        Action::CancelClose => h.closing.set(false),
        Action::OpenFontCatalog => unsafe {
            let _ = g_app_info_launch_default_for_uri(
                c"https://fonts.google.com/".as_ptr(),
                null_mut(),
                null_mut(),
            );
        },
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
        Action::OpenBrowser => {
            if let Err(e) = crate::launch_browser() {
                eprintln!("Не удалось открыть браузер FNS: {e}");
            }
        }
        Action::ReadBrowserPhoto { id } => {
            h.app
                .borrow_mut()
                .platform_result(id, Ok(serde_json::Value::Null));
        }
        Action::OpenExactAlarmSettings => {}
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
    if !h.closing.replace(true) {
        unsafe {
            evaluate(h, &crate::event("close"));
        }
        return 1;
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
            return Err("GTK could not connect to a graphical desktop.".to_string());
        }
        let window = gtk_window_new(0);
        gtk_window_set_title(window, c"FNS".as_ptr());
        gtk_window_set_default_size(window, 1440, 920);
        gtk_widget_set_size_request(window, 900, 600);
        let screen = gtk_widget_get_screen(window);
        let visual = gdk_screen_get_rgba_visual(screen);
        if !visual.is_null() {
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
        let context = webkit_web_context_new_ephemeral();
        let security = webkit_web_context_get_security_manager(context);
        webkit_security_manager_register_uri_scheme_as_secure(security, c"fns".as_ptr());
        webkit_web_context_register_uri_scheme(
            context,
            c"fns".as_ptr(),
            resource,
            null_mut(),
            None,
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
        // Keep the content transparent; the original visual layers render the window's background.
        webkit_web_view_set_background_color(
            view,
            &Rgba {
                red: 0.0,
                green: 0.0,
                blue: 0.0,
                alpha: 0.0,
            },
        );
        gtk_container_add(window, view);
        let host = Box::new(Host {
            app: RefCell::new(app),
            window,
            view,
            closing: Cell::new(false),
            alive: Cell::new(true),
            process_failed: Cell::new(false),
            confirmation_open: Cell::new(false),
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
        g_signal_connect_data(
            view,
            c"decide-policy".as_ptr(),
            cb!(decide),
            null_mut(),
            None,
            0,
        );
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
        let poll = g_timeout_add(40, replies, data);
        webkit_web_view_load_uri(view, HOME.as_ptr());
        gtk_widget_show_all(window);
        gtk_main();
        g_source_remove(poll);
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
