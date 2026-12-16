//! Linux web browser child. Deliberately separate from the FNS notes host:
//! it never opens a workspace or installs any URI handler, host object,
//! JavaScript interface, injected script, or web extension.
use crate::desktop_window::{BrowserCommand, BrowserKey, browser_command};
use crate::linux_palette::Palette;
use std::cell::Cell;
use std::ffi::{CStr, CString, c_char, c_float, c_int, c_uint, c_ulong, c_void};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::ptr::null_mut;

type Ptr = *mut c_void;
type Callback = unsafe extern "C" fn();
const MAX_URL: usize = 8_192;

#[link(name = "libgtk-3.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gtk_init_check(argc: *mut c_int, argv: *mut *mut *mut c_char) -> c_int;
    fn gtk_main();
    fn gtk_main_quit();
    fn gtk_window_new(kind: c_int) -> Ptr;
    fn gtk_window_set_title(window: Ptr, title: *const c_char);
    fn gtk_window_set_default_size(window: Ptr, w: c_int, h: c_int);
    fn gtk_container_add(container: Ptr, child: Ptr);
    fn gtk_box_new(orientation: c_int, spacing: c_int) -> Ptr;
    fn gtk_box_pack_start(b: Ptr, child: Ptr, expand: c_int, fill: c_int, padding: c_uint);
    fn gtk_button_new_with_label(label: *const c_char) -> Ptr;
    fn gtk_button_set_label(button: Ptr, label: *const c_char);
    fn gtk_entry_new() -> Ptr;
    fn gtk_entry_set_placeholder_text(entry: Ptr, text: *const c_char);
    fn gtk_entry_set_max_length(entry: Ptr, max: c_int);
    fn gtk_entry_set_text(entry: Ptr, text: *const c_char);
    fn gtk_entry_get_text(entry: Ptr) -> *const c_char;
    fn gtk_editable_select_region(entry: Ptr, start: c_int, end: c_int);
    fn gtk_label_new(text: *const c_char) -> Ptr;
    fn gtk_label_set_text(label: Ptr, text: *const c_char);
    fn gtk_label_set_xalign(label: Ptr, xalign: c_float);
    fn gtk_label_set_ellipsize(label: Ptr, mode: c_int);
    fn gtk_widget_set_tooltip_text(widget: Ptr, text: *const c_char);
    fn gtk_widget_set_sensitive(widget: Ptr, setting: c_int);
    fn gtk_widget_set_name(widget: Ptr, name: *const c_char);
    fn gtk_widget_get_screen(widget: Ptr) -> Ptr;
    fn gtk_widget_has_focus(widget: Ptr) -> c_int;
    fn gtk_widget_grab_focus(widget: Ptr);
    fn gtk_widget_show_all(widget: Ptr);
    fn gtk_widget_destroy(widget: Ptr);
    fn gtk_drag_dest_unset(widget: Ptr);
    fn gtk_css_provider_new() -> Ptr;
    fn gtk_css_provider_load_from_data(
        provider: Ptr,
        css: *const c_char,
        n: isize,
        error: *mut Ptr,
    ) -> c_int;
    fn gtk_style_context_add_provider_for_screen(screen: Ptr, p: Ptr, priority: c_uint);
    fn gtk_style_context_remove_provider_for_screen(screen: Ptr, p: Ptr);
}
#[link(name = "libgdk-3.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gdk_event_get_keyval(event: Ptr, keyval: *mut c_uint) -> c_int;
    fn gdk_event_get_state(event: Ptr, modifiers: *mut c_uint) -> c_int;
    fn gdk_keyval_to_unicode(keyval: c_uint) -> c_uint;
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
    fn g_signal_handler_disconnect(object: Ptr, id: c_ulong);
    fn g_object_unref(object: Ptr);
}
#[link(name = "libglib-2.0.so.0", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn g_uri_parse(uri: *const c_char, flags: c_uint, error: *mut Ptr) -> Ptr;
    fn g_uri_get_host(uri: Ptr) -> *const c_char;
    fn g_uri_get_scheme(uri: Ptr) -> *const c_char;
    fn g_uri_get_userinfo(uri: Ptr) -> *const c_char;
    fn g_uri_get_port(uri: Ptr) -> c_int;
    fn g_uri_unref(uri: Ptr);
}
#[link(
    name = "libwebkit2gtk-4.1.so.0",
    kind = "dylib",
    modifiers = "+verbatim"
)]
unsafe extern "C" {
    fn webkit_web_context_new_ephemeral() -> Ptr;
    fn webkit_web_context_is_ephemeral(context: Ptr) -> c_int;
    fn webkit_web_context_set_sandbox_enabled(context: Ptr, enable: c_int);
    fn webkit_web_context_get_sandbox_enabled(context: Ptr) -> c_int;
    fn webkit_web_context_set_automation_allowed(context: Ptr, allowed: c_int);
    fn webkit_web_view_new_with_context(context: Ptr) -> Ptr;
    fn webkit_web_view_get_settings(view: Ptr) -> Ptr;
    fn webkit_web_view_get_uri(view: Ptr) -> *const c_char;
    fn webkit_web_view_load_uri(view: Ptr, uri: *const c_char);
    fn webkit_web_view_go_back(view: Ptr);
    fn webkit_web_view_can_go_back(view: Ptr) -> c_int;
    fn webkit_web_view_go_forward(view: Ptr);
    fn webkit_web_view_can_go_forward(view: Ptr) -> c_int;
    fn webkit_web_view_is_loading(view: Ptr) -> c_int;
    fn webkit_web_view_reload(view: Ptr);
    fn webkit_web_view_stop_loading(view: Ptr);
    fn webkit_settings_set_enable_developer_extras(settings: Ptr, value: c_int);
    fn webkit_settings_set_enable_fullscreen(settings: Ptr, value: c_int);
    fn webkit_settings_set_javascript_can_open_windows_automatically(settings: Ptr, value: c_int);
    fn webkit_settings_set_javascript_can_access_clipboard(settings: Ptr, value: c_int);
    fn webkit_settings_set_allow_file_access_from_file_urls(settings: Ptr, value: c_int);
    fn webkit_settings_set_allow_universal_access_from_file_urls(settings: Ptr, value: c_int);
    fn webkit_settings_set_allow_top_navigation_to_data_urls(settings: Ptr, value: c_int);
    fn webkit_navigation_policy_decision_get_navigation_action(decision: Ptr) -> Ptr;
    fn webkit_navigation_action_get_request(action: Ptr) -> Ptr;
    fn webkit_response_policy_decision_get_request(decision: Ptr) -> Ptr;
    fn webkit_response_policy_decision_is_mime_type_supported(decision: Ptr) -> c_int;
    fn webkit_uri_request_get_uri(request: Ptr) -> *const c_char;
    fn webkit_policy_decision_ignore(policy: Ptr);
    fn webkit_download_cancel(download: Ptr);
    fn webkit_permission_request_deny(request: Ptr);
    fn webkit_file_chooser_request_cancel(request: Ptr);
    fn webkit_authentication_request_cancel(request: Ptr);
    fn webkit_notification_close(notification: Ptr);
    fn webkit_hit_test_result_context_is_image(hit: Ptr) -> c_int;
    fn webkit_context_menu_get_n_items(menu: Ptr) -> c_uint;
    fn webkit_context_menu_get_item_at_position(menu: Ptr, pos: c_uint) -> Ptr;
    fn webkit_context_menu_item_get_stock_action(item: Ptr) -> c_int;
    fn webkit_context_menu_remove(menu: Ptr, item: Ptr);
}

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && (b == 168 || (b == 0 && (c == 0 || c == 2)) || (b == 88 && c == 99)))
        || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
        || (a == 203 && b == 0 && c == 113))
}

fn public_v6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    // Restrict literal IPv6 to global unicast rather than accepting IPv4
    // mapped, link-local, ULA, or special transition endpoints.
    (0x2000..=0x3fff).contains(&s[0])
        && s[0] != 0x2002
        && s[0] != 0x3fff
        && !(s[0] == 0x2001 && (s[1] < 0x0200 || s[1] == 0x0db8))
}

fn local_hostname(host: &str) -> bool {
    let name = host.trim_end_matches('.').to_ascii_lowercase();
    name == "localhost"
        || (name.contains('.')
            && [
                "localhost", "local", "localdomain", "lan", "internal", "home", "home.arpa",
                "test", "invalid",
            ]
            .iter()
            .any(|suffix| name == *suffix || name.strip_suffix(*suffix).is_some_and(|p| p.ends_with('.'))))
}

fn allowed_host(host: &str) -> bool {
    let host = host.strip_suffix('.').unwrap_or(host);
    if let Ok(ip) = host.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v) => public_v4(v),
            IpAddr::V6(v) => public_v6(v),
        };
    }
    if host.len() > 253 {
        return false;
    }
    let Some((_, suffix)) = host.rsplit_once('.') else {
        return false;
    };
    // Refuse ambiguous numeric host spellings and common local-only names.
    suffix
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphabetic)
        && !local_hostname(host)
        && host.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
}

fn allowed_web_uri(uri: &CStr) -> bool {
    let Ok(s) = uri.to_str() else { return false };
    if s.len() > MAX_URL
        || s.chars().any(|c| {
            c.is_control()
                || c.is_whitespace()
                || matches!(c, '\\' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return false;
    }
    let Some((scheme, _)) = s.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return false;
    }
    // Validation parses percent encoding and IDN according to GLib rather
    // than guessing by splitting authority. No DNS resolution is performed
    // here; this is a navigation check, not a network or subresource firewall.
    unsafe {
        let parsed = g_uri_parse(uri.as_ptr(), 0, null_mut());
        if parsed.is_null() {
            return false;
        }
        let scheme = g_uri_get_scheme(parsed);
        let host = g_uri_get_host(parsed);
        let port = g_uri_get_port(parsed);
        let safe = !scheme.is_null()
            && matches!(CStr::from_ptr(scheme).to_bytes(), b"https" | b"http")
            && g_uri_get_userinfo(parsed).is_null()
            && !host.is_null()
            && (port == -1 || (1..=65535).contains(&port))
            && CStr::from_ptr(host).to_str().is_ok_and(allowed_host);
        g_uri_unref(parsed);
        safe
    }
}

fn address(input: &str) -> Option<CString> {
    let text = input.trim();
    if text.is_empty() || text.len() > MAX_URL {
        return None;
    }
    let uri = if text.contains("://") {
        CString::new(text).ok()?
    } else {
        // A bare domain opens via HTTPS, independently of the search option.
        CString::new(format!("https://{text}")).ok()?
    };
    allowed_web_uri(&uri).then_some(uri)
}

fn safe_search_phrase(text: &str) -> bool {
    // A refused navigation isn't a search term. In particular, never send a
    // pasted local path, credential, or internal address to a search service.
    if text.chars().any(|c| {
        c.is_control()
            || matches!(c, '/' | '\\' | '@' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    }) {
        return false;
    }
    let mut words = text.split_whitespace().peekable();
    let Some(first) = words.next() else { return false };
    let only_one = words.peek().is_none();
    std::iter::once(first).chain(words).all(|word| {
        // Check the whole phrase for local references, including Unicode
        // separators commonly found in text copied from a document.
        let normalized = word.replace(['。', '．', '｡'], ".");
        let w = normalized.trim_matches([
            '(', ')', '[', ']', '<', '>', '"', '\'', '«', '»', '“', '”', ',', ';', '!',
        ]);
        let authority = w.split(['?', '#']).next().unwrap_or(w);
        let host = match authority.split_once(':') {
            Some((head, rest)) if !rest.contains(':') => head,
            _ => authority,
        };
        let name = host.trim_end_matches('.').to_ascii_lowercase();
        if local_hostname(host) || name == "localdomain"
            || [".corp", ".onion", ".intranet"].iter().any(|suffix| name.ends_with(suffix))
            || (authority != w && host.contains('.'))
            || (name.len() >= 8 && name.bytes().all(|b| b.is_ascii_digit()))
            || name.strip_prefix("0x").is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return false;
        }
        if let Ok(ip) = host.trim_end_matches('.').parse::<IpAddr>() {
            return !only_one && authority == w && host == authority && match ip {
                IpAddr::V4(v) => public_v4(v),
                IpAddr::V6(v) => public_v6(v),
            };
        }
        if let Some((prefix, rest)) = w.split_once(':') {
            let scheme = prefix.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                && prefix.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b,b'+'|b'.'|b'-'));
            if w.contains("::")
                || (scheme && (!rest.is_empty() || only_one || prefix.len() == 1
                    || ["http","https","file","data","javascript","about","blob","content","fns"]
                        .iter().any(|s| prefix.eq_ignore_ascii_case(s))))
            {
                return false;
            }
        }
        // Do not turn malformed stand-alone hostnames or obfuscated numeric
        // hosts into search terms. Versions in a phrase (FNS 2.3.1) are fine.
        let bare = w.trim_end_matches('.');
        !(bare.contains('.') && (only_one || bare.contains('%')
            || bare.split('.').any(|p| p.starts_with("0x") || p.starts_with("0X"))))
    })
}

fn omnibox(input: &str) -> Option<CString> {
    if let Some(uri) = address(input) {
        return Some(uri);
    }
    let text = input.trim();
    if text.is_empty() || text.len() > MAX_URL || !safe_search_phrase(text) {
        return None;
    }
    const QUERY: &str = "https://duckduckgo.com/?q=";
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut uri = String::with_capacity((QUERY.len() + text.len() * 3).min(MAX_URL));
    uri.push_str(QUERY);
    for &byte in text.as_bytes() {
        let ordinary = byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~');
        let encoded_size = if ordinary { 1 } else { 3 };
        if uri.len() + encoded_size > MAX_URL {
            return None;
        }
        if ordinary {
            uri.push(char::from(byte));
        } else {
            uri.push('%');
            uri.push(char::from(HEX[usize::from(byte >> 4)]));
            uri.push(char::from(HEX[usize::from(byte & 15)]));
        }
    }
    CString::new(uri).ok()
}

struct Browser {
    view: Ptr,
    window: Ptr,
    entry: Ptr,
    back: Ptr,
    forward: Ptr,
    reload: Ptr,
    status: Ptr,
    provider: Ptr,
    styled: Cell<bool>,
    alive: Cell<bool>,
    had_error: Cell<bool>,
}

impl Browser {
    fn message(&self, text: &CStr) {
        if self.alive.get() {
            unsafe { gtk_label_set_text(self.status, text.as_ptr()) };
        }
    }
    fn navigate(&self, uri: &CStr) {
        self.had_error.set(false);
        self.message(c"Загрузка…");
        unsafe {
            gtk_entry_set_text(self.entry, uri.as_ptr());
            gtk_widget_grab_focus(self.view);
            webkit_web_view_load_uri(self.view, uri.as_ptr());
        }
    }
    fn set_rules_message(&self) {
        self.message(c"Изолированный сеанс · история и cookies удаляются после закрытия");
    }
    fn failed(&self, message: &CStr) {
        self.had_error.set(true);
        self.message(message);
    }
    fn update_controls(&self, update_address: bool) {
        if !self.alive.get() {
            return;
        }
        unsafe {
            gtk_widget_set_sensitive(self.back, webkit_web_view_can_go_back(self.view));
            gtk_widget_set_sensitive(self.forward, webkit_web_view_can_go_forward(self.view));
            let loading = webkit_web_view_is_loading(self.view) != 0;
            let uri = webkit_web_view_get_uri(self.view);
            let loaded = !uri.is_null() && allowed_web_uri(CStr::from_ptr(uri));
            gtk_widget_set_sensitive(self.reload, (loaded || loading).into());
            gtk_button_set_label(
                self.reload,
                if loading {
                    c"Стоп"
                } else {
                    c"Обновить"
                }
                .as_ptr(),
            );
            if loaded && update_address && gtk_widget_has_focus(self.entry) == 0 {
                gtk_entry_set_text(self.entry, uri);
            }
        }
    }
}

unsafe extern "C" fn submit(_: Ptr, data: Ptr) {
    // SAFETY: the GTK main thread owns Browser and all signal connections
    // until the window is destroyed and gtk_main has returned.
    let h = unsafe { &*data.cast::<Browser>() };
    if !h.alive.get() {
        return;
    }
    let input = unsafe { gtk_entry_get_text(h.entry) };
    if let Some(uri) = (!input.is_null())
        .then(|| unsafe { CStr::from_ptr(input) }.to_str().ok())
        .flatten()
        .and_then(omnibox)
    {
        h.navigate(&uri);
    } else {
        h.failed(c"Введи адрес HTTP(S) или слова для поиска. Локальные и нестандартные адреса не открываются.");
    }
}
unsafe extern "C" fn back(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    if h.alive.get() {
        unsafe { webkit_web_view_go_back(h.view) };
    }
}
unsafe extern "C" fn forward(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    if h.alive.get() {
        unsafe { webkit_web_view_go_forward(h.view) };
    }
}
unsafe extern "C" fn reload_or_stop(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    if h.alive.get() {
        unsafe {
            if webkit_web_view_is_loading(h.view) != 0 {
                webkit_web_view_stop_loading(h.view);
            } else {
                let uri = webkit_web_view_get_uri(h.view);
                if !uri.is_null() && allowed_web_uri(CStr::from_ptr(uri)) {
                    webkit_web_view_reload(h.view);
                }
            }
        }
    }
}
unsafe extern "C" fn key_press(_: Ptr, event: Ptr, data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Browser>() };
    if !h.alive.get() {
        return 0;
    }
    let (mut key, mut state) = (0, 0);
    unsafe {
        if gdk_event_get_keyval(event, &mut key) == 0 || gdk_event_get_state(event, &mut state) == 0
        {
            return 0;
        }
        // Leave AltGr and desktop/system combinations to the active editor.
        if state & (128 | (7 << 26)) != 0 {
            return 0;
        }
        let address = || {
            gtk_widget_grab_focus(h.entry);
            gtk_editable_select_region(h.entry, 0, -1);
        };
        let has_page = || {
            let uri = webkit_web_view_get_uri(h.view);
            !uri.is_null() && allowed_web_uri(CStr::from_ptr(uri))
        };
        let key = match key {
            0xffc2 => BrowserKey::F5,
            0xffc3 => BrowserKey::F6,
            0xff51 => BrowserKey::Left,
            0xff53 => BrowserKey::Right,
            0xff1b if state & 13 == 0 && gtk_widget_has_focus(h.entry) != 0 => {
                if has_page() {
                    gtk_widget_grab_focus(h.view);
                    h.update_controls(true);
                } else {
                    gtk_entry_set_text(h.entry, c"".as_ptr());
                }
                return 1;
            }
            _ => BrowserKey::Letter(char::from_u32(gdk_keyval_to_unicode(key)).unwrap_or_default()),
        };
        match browser_command(key, state & 4 != 0, state & 8 != 0, state & 1 != 0) {
            Some(BrowserCommand::Address) => address(),
            Some(BrowserCommand::Cycle { .. }) => {
                if gtk_widget_has_focus(h.view) != 0 || !has_page() {
                    address();
                } else {
                    gtk_widget_grab_focus(h.view);
                }
            }
            Some(BrowserCommand::Close) => gtk_widget_destroy(h.window),
            Some(BrowserCommand::Reload) => reload_or_stop(h.window, data),
            Some(BrowserCommand::Back) => back(h.window, data),
            Some(BrowserCommand::Forward) => forward(h.window, data),
            None => return 0,
        }
    }
    1
}
unsafe extern "C" fn destroyed(_: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    h.alive.set(false);
    unsafe { gtk_main_quit() };
}
unsafe extern "C" fn changed_uri(_: Ptr, _: Ptr, data: Ptr) {
    unsafe { &*data.cast::<Browser>() }.update_controls(true);
}
unsafe extern "C" fn load_changed(_: Ptr, event: c_int, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    if event == 0 {
        h.had_error.set(false);
        h.message(c"Загрузка…");
    } else if event == 3 && !h.had_error.get() {
        h.set_rules_message();
    }
    h.update_controls(true);
}
unsafe extern "C" fn load_failed(_: Ptr, _: c_int, _: *const c_char, _: Ptr, data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Browser>() };
    if !h.had_error.get() {
        h.failed(c"Не удалось загрузить страницу. Проверь адрес и соединение.");
    }
    h.update_controls(false);
    1
}
unsafe extern "C" fn bad_tls(_: Ptr, _: *const c_char, _: Ptr, _: c_uint, data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Browser>() };
    h.failed(c"Небезопасный сертификат. Страница не открыта.");
    1
}
unsafe extern "C" fn process_terminated(_: Ptr, _: c_int, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    h.failed(c"Веб-процесс завершился. Открой адрес снова или закрой окно браузера.");
    h.update_controls(false);
}
unsafe extern "C" fn decide(_: Ptr, decision: Ptr, kind: c_int, data: Ptr) -> c_int {
    let h = unsafe { &*data.cast::<Browser>() };
    unsafe {
        let req = match kind {
            // NAVIGATION_ACTION and RESPONSE carry different object types.
            0 => {
                let action = webkit_navigation_policy_decision_get_navigation_action(decision);
                if action.is_null() {
                    null_mut()
                } else {
                    webkit_navigation_action_get_request(action)
                }
            }
            2 if webkit_response_policy_decision_is_mime_type_supported(decision) != 0 => {
                webkit_response_policy_decision_get_request(decision)
            }
            _ => null_mut(),
        };
        if h.alive.get() && !req.is_null() {
            let uri = webkit_uri_request_get_uri(req);
            if !uri.is_null() && allowed_web_uri(CStr::from_ptr(uri)) {
                return 0;
            }
        }
        webkit_policy_decision_ignore(decision);
    }
    h.failed(match kind {
        1 => c"Всплывающее окно заблокировано.",
        2 => c"Загрузка файла или переход на неподдерживаемый адрес заблокированы.",
        _ => c"Переход заблокирован. Разрешены только обычные веб-адреса HTTP(S).",
    });
    1
}
unsafe extern "C" fn no_download(_: Ptr, download: Ptr, data: Ptr) {
    unsafe { webkit_download_cancel(download) };
    unsafe { &*data.cast::<Browser>() }.failed(c"Загрузка файлов в этом браузере отключена.");
}
unsafe extern "C" fn no_permission(_: Ptr, permission: Ptr, _: Ptr) -> c_int {
    unsafe { webkit_permission_request_deny(permission) };
    1
}
unsafe extern "C" fn no_file(_: Ptr, req: Ptr, data: Ptr) -> c_int {
    unsafe { webkit_file_chooser_request_cancel(req) };
    unsafe { &*data.cast::<Browser>() }.message(c"Доступ сайтов к локальным файлам отключён.");
    1
}
unsafe extern "C" fn no_authentication(_: Ptr, req: Ptr, _: Ptr) -> c_int {
    unsafe { webkit_authentication_request_cancel(req) };
    1
}
unsafe extern "C" fn no_notification(_: Ptr, n: Ptr, _: Ptr) -> c_int {
    unsafe { webkit_notification_close(n) };
    1
}
unsafe extern "C" fn no_script_dialog(_: Ptr, _: Ptr, _: Ptr) -> c_int {
    // This is a synchronous denial. The signal owns the borrowed dialog
    // and closes it on final unref; explicit close is for an async owner.
    1
}
unsafe extern "C" fn no_print(_: Ptr, _: Ptr, _: Ptr) -> c_int {
    1
}
unsafe extern "C" fn no_fullscreen(_: Ptr, _: Ptr) -> c_int {
    1
}
const COPY_IMAGE_TO_CLIPBOARD: c_int = 7; // WebKitContextMenuAction, API 4.1.
unsafe fn strip_image_menu(menu: Ptr) -> bool {
    let mut kept = false;
    unsafe {
        for i in (0..webkit_context_menu_get_n_items(menu)).rev() {
            let item = webkit_context_menu_get_item_at_position(menu, i);
            if item.is_null() {
                continue;
            }
            if !kept && webkit_context_menu_item_get_stock_action(item) == COPY_IMAGE_TO_CLIPBOARD {
                kept = true;
            } else {
                webkit_context_menu_remove(menu, item);
            }
        }
    }
    kept
}
unsafe extern "C" fn image_context_menu(_: Ptr, menu: Ptr, _: Ptr, hit: Ptr, _: Ptr) -> c_int {
    // Keep only the engine's existing action for the specific clicked image.
    // No URL fetching, custom handler, filesystem action, or FNS data access.
    if menu.is_null()
        || hit.is_null()
        || unsafe { webkit_hit_test_result_context_is_image(hit) } == 0
    {
        return 1;
    }
    (!unsafe { strip_image_menu(menu) }).into()
}

unsafe extern "C" fn theme_changed(settings: Ptr, _: Ptr, data: Ptr) {
    let h = unsafe { &*data.cast::<Browser>() };
    if h.alive.get() && !h.provider.is_null() {
        unsafe {
            let enabled = !crate::linux::high_contrast(settings);
            if h.styled.replace(enabled) != enabled {
                let screen = gtk_widget_get_screen(h.window);
                if enabled {
                    gtk_style_context_add_provider_for_screen(screen, h.provider, 600);
                } else {
                    gtk_style_context_remove_provider_for_screen(screen, h.provider);
                }
            }
        }
    }
}

pub(crate) fn run_browser(palette: Palette) -> Result<(), String> {
    if std::env::var_os("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS").is_some() {
        return Err("WebKit запущен с отключённой изоляцией. Браузер FNS не открылся.".into());
    }
    unsafe {
        if gtk_init_check(null_mut(), null_mut()) == 0 {
            return Err("Не удалось открыть окно браузера: GTK не нашёл дисплей.".into());
        }
        let context = webkit_web_context_new_ephemeral();
        if context.is_null() {
            return Err("Не удалось создать временный веб-сеанс.".into());
        }
        webkit_web_context_set_sandbox_enabled(context, 1);
        webkit_web_context_set_automation_allowed(context, 0);
        if webkit_web_context_get_sandbox_enabled(context) == 0
            || webkit_web_context_is_ephemeral(context) == 0
        {
            g_object_unref(context);
            return Err("Не удалось включить изолированный временный сеанс WebKit.".into());
        }
        let window = gtk_window_new(0);
        let view = webkit_web_view_new_with_context(context);
        if view.is_null() {
            gtk_widget_destroy(window);
            g_object_unref(context);
            return Err("Не удалось создать страницу браузера.".into());
        }
        let settings = webkit_web_view_get_settings(view);
        webkit_settings_set_enable_developer_extras(settings, 0);
        webkit_settings_set_enable_fullscreen(settings, 0);
        webkit_settings_set_javascript_can_open_windows_automatically(settings, 0);
        webkit_settings_set_javascript_can_access_clipboard(settings, 0);
        webkit_settings_set_allow_file_access_from_file_urls(settings, 0);
        webkit_settings_set_allow_universal_access_from_file_urls(settings, 0);
        webkit_settings_set_allow_top_navigation_to_data_urls(settings, 0);
        gtk_drag_dest_unset(view);

        gtk_window_set_title(window, c"FNS • Интернет".as_ptr());
        gtk_window_set_default_size(window, 1080, 740);
        let shell = gtk_box_new(1, 0);
        let bar = gtk_box_new(0, 6);
        gtk_widget_set_name(bar, c"fns-browser-toolbar".as_ptr());
        let entry = gtk_entry_new();
        gtk_entry_set_placeholder_text(entry, c"Адрес сайта или поиск DuckDuckGo".as_ptr());
        gtk_entry_set_max_length(entry, MAX_URL as c_int);
        let prev = gtk_button_new_with_label(c"Назад".as_ptr());
        let next = gtk_button_new_with_label(c"Вперёд".as_ptr());
        let reload = gtk_button_new_with_label(c"Обновить".as_ptr());
        let go = gtk_button_new_with_label(c"Открыть".as_ptr());
        gtk_widget_set_tooltip_text(prev, c"Назад · Alt+←".as_ptr());
        gtk_widget_set_tooltip_text(next, c"Вперёд · Alt+→".as_ptr());
        gtk_widget_set_tooltip_text(reload, c"Обновить или остановить · Ctrl+R".as_ptr());
        gtk_widget_set_tooltip_text(entry, c"Адрес: Ctrl+L · Переключить фокус: F6 · Закрыть: Ctrl+W".as_ptr());
        for w in [prev, next, reload] {
            gtk_box_pack_start(bar, w, 0, 0, 0);
        }
        gtk_box_pack_start(bar, entry, 1, 1, 0);
        gtk_box_pack_start(bar, go, 0, 0, 0);
        let status = gtk_label_new(c"Изолированный сеанс · введи адрес или запрос и нажми Enter".as_ptr());
        gtk_widget_set_name(status, c"fns-browser-status".as_ptr());
        gtk_label_set_xalign(status, 0.0);
        gtk_label_set_ellipsize(status, 3);
        gtk_box_pack_start(shell, bar, 0, 0, 0);
        gtk_box_pack_start(shell, view, 1, 1, 0);
        gtk_box_pack_start(shell, status, 0, 0, 0);
        gtk_container_add(window, shell);

        let screen = gtk_widget_get_screen(window);
        let provider = gtk_css_provider_new();
        let css = palette.css();
        let loaded = gtk_css_provider_load_from_data(provider, css.as_ptr(), -1, null_mut()) != 0;
        let host = Box::new(Browser {
            view,
            window,
            entry,
            back: prev,
            forward: next,
            reload,
            status,
            provider: if loaded { provider } else { null_mut() },
            styled: Cell::new(false),
            alive: Cell::new(true),
            had_error: Cell::new(false),
        });
        let data = (&*host as *const Browser).cast_mut().cast();
        // GObject stores the typed signal trampoline as a generic GCallback;
        // every explicit callback above matches its named signal's ABI.
        macro_rules! signal {
            ($object:expr, $name:expr, $cb:ident) => {
                g_signal_connect_data(
                    $object,
                    $name.as_ptr(),
                    std::mem::transmute::<*const (), Callback>($cb as *const ()),
                    data,
                    None,
                    0,
                )
            };
        }
        signal!(window, c"destroy", destroyed);
        signal!(window, c"key-press-event", key_press);
        signal!(entry, c"activate", submit);
        signal!(go, c"clicked", submit);
        signal!(prev, c"clicked", back);
        signal!(next, c"clicked", forward);
        signal!(reload, c"clicked", reload_or_stop);
        signal!(view, c"notify::uri", changed_uri);
        signal!(view, c"notify::is-loading", changed_uri);
        signal!(view, c"load-changed", load_changed);
        signal!(view, c"load-failed", load_failed);
        signal!(view, c"load-failed-with-tls-errors", bad_tls);
        signal!(view, c"web-process-terminated", process_terminated);
        signal!(view, c"decide-policy", decide);
        signal!(view, c"permission-request", no_permission);
        signal!(view, c"run-file-chooser", no_file);
        signal!(view, c"authenticate", no_authentication);
        signal!(view, c"show-notification", no_notification);
        signal!(view, c"script-dialog", no_script_dialog);
        signal!(view, c"print", no_print);
        signal!(view, c"enter-fullscreen", no_fullscreen);
        signal!(view, c"context-menu", image_context_menu);
        let download_handler = signal!(context, c"download-started", no_download);
        let gtk_settings = crate::linux::gtk_settings_get_for_screen(screen);
        let theme_handler = if gtk_settings.is_null() {
            0
        } else {
            signal!(gtk_settings, c"notify::gtk-theme-name", theme_changed)
        };
        theme_changed(gtk_settings, null_mut(), data);

        gtk_widget_show_all(window);
        host.update_controls(false);
        gtk_widget_grab_focus(entry);
        gtk_main();
        if host.alive.get() {
            host.alive.set(false);
            gtk_widget_destroy(window);
        }
        g_signal_handler_disconnect(context, download_handler);
        if theme_handler != 0 {
            g_signal_handler_disconnect(gtk_settings, theme_handler);
        }
        if host.styled.get() {
            gtk_style_context_remove_provider_for_screen(screen, provider);
        }
        g_object_unref(provider);
        g_object_unref(context);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gtk_parses_the_toolbar_styles_without_a_display_or_website() {
        for sample in [
            "#ffffff#111111#777777",
            "#010203#fff0ff#fefbad",
            "#333333#333333#333333",
        ] {
            let css = Palette::parse(sample.as_bytes()).unwrap().css();
            unsafe {
                let provider = gtk_css_provider_new();
                let mut error = null_mut();
                let ok = gtk_css_provider_load_from_data(provider, css.as_ptr(), -1, &mut error);
                g_object_unref(provider);
                assert!(ok != 0 && error.is_null(), "GTK rejected toolbar CSS");
            }
        }
    }

    #[link(
        name = "libwebkit2gtk-4.1.so.0",
        kind = "dylib",
        modifiers = "+verbatim"
    )]
    unsafe extern "C" {
        fn webkit_context_menu_new() -> Ptr;
        fn webkit_context_menu_item_new_from_stock_action(action: c_int) -> Ptr;
        fn webkit_context_menu_append(menu: Ptr, item: Ptr);
    }

    #[test]
    fn context_menu_keeps_only_the_engine_image_copy_action() {
        unsafe {
            let menu = webkit_context_menu_new();
            for action in [2, 6, 8, 7, 7, 3] {
                let item = webkit_context_menu_item_new_from_stock_action(action);
                assert!(!item.is_null());
                webkit_context_menu_append(menu, item);
            }
            assert!(strip_image_menu(menu));
            assert_eq!(webkit_context_menu_get_n_items(menu), 1);
            let action = webkit_context_menu_get_item_at_position(menu, 0);
            assert_eq!(
                webkit_context_menu_item_get_stock_action(action),
                COPY_IMAGE_TO_CLIPBOARD
            );
            g_object_unref(menu);
        }
    }

    #[test]
    fn public_addresses_and_standard_web_forms() {
        for uri in [
            "example.org",
            "HTTPS://example.org/products?q=blue%20box",
            "https://пример.рф/",
            "https://www.example.org.:8443/a",
            "http://8.8.8.8/",
            "https://[2606:4700:4700::1111]/",
        ] {
            assert!(address(uri).is_some(), "{uri}");
        }
        assert_eq!(
            address(" example.org/path ").unwrap().to_str().unwrap(),
            "https://example.org/path"
        );
    }

    #[test]
    fn omnibox_encodes_search_terms_without_changing_web_addresses() {
        for (input, expected) in [
            ("example.org", "https://example.org"),
            ("http://example.org:8443/path", "http://example.org:8443/path"),
            (" rust   linux ", "https://duckduckgo.com/?q=rust%20%20%20linux"),
            ("2026", "https://duckduckgo.com/?q=2026"),
            ("100% glass", "https://duckduckgo.com/?q=100%25%20glass"),
            ("local home ideas", "https://duckduckgo.com/?q=local%20home%20ideas"),
            ("FNS 2.3.1", "https://duckduckgo.com/?q=FNS%202.3.1"),
            ("C++ & Rust?", "https://duckduckgo.com/?q=C%2B%2B%20%26%20Rust%3F"),
            ("пример текста", "https://duckduckgo.com/?q=%D0%BF%D1%80%D0%B8%D0%BC%D0%B5%D1%80%20%D1%82%D0%B5%D0%BA%D1%81%D1%82%D0%B0"),
            ("FNS 🦉 #1", "https://duckduckgo.com/?q=FNS%20%F0%9F%A6%89%20%231"),
        ] {
            let actual = omnibox(input).unwrap();
            assert_eq!(actual.to_str().unwrap(), expected);
            assert!(allowed_web_uri(&actual));
        }
        assert!(address("rust linux").is_none());
    }

    #[test]
    fn refused_addresses_and_controls_never_become_search_queries() {
        for input in [
            "",
            "  ",
            "file:///tmp/private",
            "fns://app/",
            "javascript:alert(1)",
            "data:text,private",
            "view-source:example.org",
            "C:\\Users\\a\\secret",
            "vault/secret",
            "http://example.org:99999",
            "https :// example.org",
            "https://user:pass@example.org",
            "www..example.org",
            "example.org/search terms",
            "example.org?token=private text",
            "rust\nlinux",
            "rust\u{202e}linux",
            "localhost",
            "localhost:4443",
            "myrouter.local",
            "router.home.arpa",
            "localhost?value",
            "127.0.0.1",
            "private router 192.168.10.1:8080",
            "private router [::1]",
            "http://[fd12::beef]/",
            "internal 127.0.0.1?token=x",
            "найти «localhost»",
            "local router.home.arpa.",
            "office ROUTER。INTERNAL",
            "office host.corp",
            "local 127。0。0。1",
            "2130706433",
            "0x7f000001",
            "0x7f.1",
        ] {
            assert!(omnibox(input).is_none(), "{input}");
        }
        assert!(omnibox(&"я".repeat(1400)).is_none());
    }

    #[test]
    fn disallowed_protocols_credentials_and_malformed_uris() {
        for uri in [
            "file:///tmp/internal",
            "content://notes/",
            "fns://app/",
            "javascript:alert(1)",
            "data:text/html,test",
            "about:blank",
            "unix:/notes",
            "//example.org",
            "https://a@example.org/",
            "https://example.org@8.8.8.8/",
            "https://example.org:0/",
            "https://example.org:70000/",
            "example.org/search terms",
            "https://www.example.org\\else.example.org",
            "https:///example.org",
            "https://example.org/\u{202e}",
        ] {
            assert!(address(uri).is_none(), "{uri}");
        }
    }

    #[test]
    fn no_private_or_ambiguous_destinations_from_navigation() {
        for uri in [
            "http://localhost/",
            "http://localhost./",
            "http://child.localhost/",
            "http://router.local/",
            "https://router.home.arpa/",
            "http://127.0.0.1/",
            "http://2130706433/",
            "http://0177.0.0.1/",
            "http://0x7f.1/",
            "http://%31%32%37.0.0.1/",
            "http://169.254.169.254/",
            "http://100.64.1.1/",
            "http://192.168.3.2/",
            "http://172.31.0.1/",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://[fc01::1]/",
            "http://[fe80::30]/",
            "http://[2002:7f00:1::]/",
        ] {
            let c = CString::new(uri).unwrap();
            assert!(!allowed_web_uri(&c), "{uri}");
        }
    }
}
