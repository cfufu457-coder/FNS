//! Standalone, unprivileged WebView2 window; launched before FNS workspace
//! initialization. No workspace HTML, file browsing, scripts, host objects,
//! message handlers or other FNS bridge. A new InPrivate profile per run.
#[path = "browser_url.rs"]
mod url_policy;

use crate::loader;
use std::{
    cell::{Cell, RefCell},
    env, fs,
    path::{Path, PathBuf},
    rc::Rc,
    sync::mpsc,
    time::{Duration, SystemTime},
};
use webview2_com::{
    AcceleratorKeyPressedEventHandler, BasicAuthenticationRequestedEventHandler,
    CallDevToolsProtocolMethodCompletedHandler, ClientCertificateRequestedEventHandler,
    ContextMenuRequestedEventHandler, CreateCoreWebView2ControllerCompletedHandler,
    CreateCoreWebView2EnvironmentCompletedHandler, DownloadStartingEventHandler,
    HistoryChangedEventHandler, LaunchingExternalUriSchemeEventHandler,
    Microsoft::Web::WebView2::Win32::*, NavigationCompletedEventHandler,
    NavigationStartingEventHandler, NewWindowRequestedEventHandler,
    PermissionRequestedEventHandler, ProcessFailedEventHandler,
    ServerCertificateErrorDetectedEventHandler, SourceChangedEventHandler,
    WebResourceRequestedEventHandler, take_pwstr,
};
use windows::{
    Win32::{
        Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::Gdi::{COLOR_WINDOW, DEFAULT_GUI_FONT, GetStockObject, HBRUSH, UpdateWindow},
        System::{
            Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize},
            LibraryLoader::GetModuleHandleW,
        },
        UI::{
            Controls::{EM_LIMITTEXT, EM_SETCUEBANNER, EM_SETSEL},
            HiDpi::{GetDpiForSystem, GetDpiForWindow},
            Input::KeyboardAndMouse::{
                EnableWindow, GetFocus, GetKeyState, SetFocus, VK_CONTROL, VK_F5, VK_LEFT, VK_MENU,
                VK_RETURN, VK_RIGHT,
            },
            WindowsAndMessaging::*,
        },
    },
    core::{BOOL, Error, HSTRING, Interface, PCWSTR, PWSTR, Result as WinResult, w},
};

const BROWSER_CLASS: PCWSTR = w!("FNS.StandaloneBrowser");
const TITLE: PCWSTR = w!("FNS · Браузер");
const NOTICE: PCWSTR = w!("Отдельный сеанс. Фото: правая кнопка → копировать изображение.");
const BACK: u16 = 2001;
const FORWARD: u16 = 2002;
const RELOAD: u16 = 2003;
const ADDRESS: u16 = 2004;
const GO: u16 = 2005;
const STATUS: u16 = 2006;
const ADDR_FOCUS: u16 = 2007;
const SHORTCUT: u32 = WM_APP + 20;
const RENDERER_FAILED: u32 = WM_APP + 21;

thread_local! {
    static BROWSER: RefCell<Option<Rc<Browser>>> = const { RefCell::new(None) };
}

struct TempProfile(PathBuf);
impl TempProfile {
    fn new() -> Result<Self, String> {
        // WebView2 environment variables may otherwise substitute its data
        // directory or runtime, defeating isolation. No inherited overrides
        // are honored by this standalone window.
        if env::vars_os().any(|(name, _)| {
            name.to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("WEBVIEW2_")
        }) {
            return Err(
                "Для отдельного браузера убери переопределения WEBVIEW2_ и попробуй снова.".into(),
            );
        }
        let epoch = SystemTime::UNIX_EPOCH
            .elapsed()
            .map_err(|e| e.to_string())?
            .as_nanos();
        let base = env::temp_dir();
        for serial in 0..16 {
            let path = base.join(format!(
                "FNS-web-session-{}-{epoch}-{serial}",
                std::process::id()
            ));
            match fs::create_dir(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("Не удалось создать временный профиль: {e}")),
            }
        }
        Err("Не удалось выделить отдельный профиль браузера.".into())
    }
}
impl Drop for TempProfile {
    fn drop(&mut self) {
        // A renderer may release its handles after the controller closes.
        // On interruption the directory can remain, but it is never reused.
        for _ in 0..9 {
            match fs::remove_dir_all(&self.0) {
                Ok(()) => break,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
                Err(_) => std::thread::sleep(Duration::from_millis(45)),
            }
        }
    }
}

fn init_browser(
    hwnd: HWND,
    profile: &Path,
) -> Result<(ICoreWebView2Environment, ICoreWebView2Controller), String> {
    let profile = profile.join("WebView2");
    fs::create_dir(&profile).map_err(|e| format!("Не удалось создать приватный профиль: {e}"))?;
    let loader_dir = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("Не удалось определить локальную папку Windows для WebView2.")?
        .join("FNS-WebView2-Helper");
    let expected = profile.clone();
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| {
            loader::create_environment_with_loader(&profile, &loader_dir, &handler)
                .map_err(Into::into)
        }),
        Box::new(move |result, environment| {
            result?;
            let _ = tx.send(environment);
            Ok(())
        }),
    )
    .map_err(|e| format!("Не удалось запустить среду WebView2: {e}"))?;
    let environment = rx
        .recv()
        .ok()
        .flatten()
        .ok_or("Среда WebView2 недоступна.")?;

    let directory = unsafe {
        // Check the effective directory as well (administrative policies can
        // override the explicit constructor argument).
        let mut path = PWSTR::null();
        environment
            .cast::<ICoreWebView2Environment7>()
            .and_then(|env| env.UserDataFolder(&mut path))
            .map_err(|_| "Нужно обновить Microsoft Edge WebView2 Runtime.")?;
        PathBuf::from(take_pwstr(path))
    };
    if !matches!(
        (expected.canonicalize(), directory.canonicalize()), (Ok(a), Ok(b)) if a == b
    ) {
        return Err(
            "Настройки WebView2 переопределили путь к отдельному профилю. Браузер остановлен."
                .into(),
        );
    }
    let features = environment
        .cast::<ICoreWebView2Environment10>()
        .map_err(|_| "Нужно обновить Microsoft Edge WebView2 Runtime.")?;
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| unsafe {
            let options = features.CreateCoreWebView2ControllerOptions()?;
            options.SetProfileName(w!("FNSIndependentSession"))?;
            options.SetIsInPrivateModeEnabled(true)?;
            features
                .CreateCoreWebView2ControllerWithOptions(hwnd, &options, &handler)
                .map_err(Into::into)
        }),
        Box::new(move |result, controller| {
            result?;
            let _ = tx.send(controller);
            Ok(())
        }),
    )
    .map_err(|e| format!("Не удалось открыть отдельный приватный сеанс: {e}"))?;
    let controller = rx
        .recv()
        .ok()
        .flatten()
        .ok_or("Не удалось запустить отдельный контроллер WebView2.")?;
    Ok((environment, controller))
}

struct Parts {
    back: HWND,
    forward: HWND,
    reload: HWND,
    address: HWND,
    go: HWND,
    status: HWND,
}
struct Browser {
    hwnd: HWND,
    parts: Parts,
    controller: ICoreWebView2Controller,
    view: ICoreWebView2,
    alive: Cell<bool>,
}

fn ctrl() -> bool {
    unsafe { GetKeyState(i32::from(VK_CONTROL.0)) < 0 }
}
fn alt() -> bool {
    unsafe { GetKeyState(i32::from(VK_MENU.0)) < 0 }
}
fn shortcut(key: u32) -> Option<u16> {
    if key == u32::from(VK_F5.0) {
        Some(RELOAD)
    } else if key == u32::from(b'L') && ctrl() {
        Some(ADDR_FOCUS)
    } else if key == u32::from(b'R') && ctrl() {
        Some(RELOAD)
    } else if key == u32::from(VK_LEFT.0) && alt() {
        Some(BACK)
    } else if key == u32::from(VK_RIGHT.0) && alt() {
        Some(FORWARD)
    } else {
        None
    }
}

// Single static defensive browser-engine setting. No page, renderer,
// bridge message or command-line argument can select a protocol method or
// obtain its result. The ordinary DevTools UI remains disabled.
fn block_file_choosers(view: &ICoreWebView2) -> WinResult<()> {
    let owned = view.clone();
    CallDevToolsProtocolMethodCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| unsafe {
            owned
                .CallDevToolsProtocolMethod(
                    w!("Page.setInterceptFileChooserDialog"),
                    w!(r#"{"enabled":true,"mode":"cancel"}"#),
                    &handler,
                )
                .map_err(Into::into)
        }),
        Box::new(|result, _| result),
    )
    .map_err(|e| Error::new(windows::Win32::Foundation::E_ACCESSDENIED, e.to_string()))
}

fn install_copy_image(view: &ICoreWebView2, token: &mut i64) -> WinResult<()> {
    unsafe {
        view.cast::<ICoreWebView2_11>()?.add_ContextMenuRequested(
            &ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                // Suppress first, including on an error while pruning. Only
                // Chromium's built-in raster copy is kept, never URL, Save As,
                // Open, browser commands or a host-controlled file read.
                args.SetHandled(true)?;
                let target = args.ContextMenuTarget()?;
                let mut kind = COREWEBVIEW2_CONTEXT_MENU_TARGET_KIND::default();
                target.Kind(&mut kind)?;
                if kind != COREWEBVIEW2_CONTEXT_MENU_TARGET_KIND_IMAGE {
                    return Ok(());
                }
                let items = args.MenuItems()?;
                let mut count = 0;
                items.Count(&mut count)?;
                let mut keep = false;
                for i in (0..count).rev() {
                    let item = items.GetValueAtIndex(i)?;
                    let (mut name, mut kind, mut enabled) = (
                        PWSTR::null(),
                        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default(),
                        BOOL(0),
                    );
                    item.Name(&mut name)?;
                    let is_copy = take_pwstr(name) == "copyImage";
                    item.Kind(&mut kind)?;
                    item.IsEnabled(&mut enabled)?;
                    if is_copy
                        && kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND
                        && enabled.as_bool()
                        && !keep
                    {
                        keep = true;
                    } else {
                        items.RemoveValueAtIndex(i)?;
                    }
                }
                items.Count(&mut count)?;
                if keep && count == 1 {
                    args.SetHandled(false)?;
                }
                Ok(())
            })),
            token,
        )
    }
}

impl Browser {
    fn configure(self: &Rc<Self>, environment: &ICoreWebView2Environment) -> WinResult<()> {
        // All hooks are installed before any user navigation. Fail closed if
        // the installed runtime lacks a needed policy interface.
        unsafe {
            let settings = self.view.Settings()?;
            settings.SetIsWebMessageEnabled(false)?;
            settings.SetAreHostObjectsAllowed(false)?;
            settings.SetAreDevToolsEnabled(false)?;
            settings.SetAreDefaultContextMenusEnabled(false)?;
            settings.SetAreDefaultScriptDialogsEnabled(false)?;
            settings.SetIsStatusBarEnabled(false)?;
            settings
                .cast::<ICoreWebView2Settings3>()?
                .SetAreBrowserAcceleratorKeysEnabled(false)?;
            let settings = settings.cast::<ICoreWebView2Settings4>()?;
            settings.SetIsPasswordAutosaveEnabled(false)?;
            settings.SetIsGeneralAutofillEnabled(false)?;
            block_file_choosers(&self.view)?;
            self.controller
                .cast::<ICoreWebView2Controller4>()?
                .SetAllowExternalDrop(false)?;

            let mut actual_in_private = BOOL(0);
            self.view
                .cast::<ICoreWebView2_13>()?
                .Profile()?
                .IsInPrivateModeEnabled(&mut actual_in_private)?;
            if !actual_in_private.as_bool() {
                return Err(Error::new(
                    windows::Win32::Foundation::E_ACCESSDENIED,
                    "WebView2 не включил InPrivate",
                ));
            }
            let mut token = 0;
            install_copy_image(&self.view, &mut token)?;
            // The context event is only emitted when native menus are enabled.
            // Enable it only after the filtering handler was installed.
            settings.SetAreDefaultContextMenusEnabled(true)?;
            self.view
                .cast::<ICoreWebView2_14>()?
                .add_ServerCertificateErrorDetected(
                    &ServerCertificateErrorDetectedEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_CANCEL)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            let filtered = self.view.cast::<ICoreWebView2_22>()?;
            filtered.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
            let environment = environment.clone();
            self.view.add_WebResourceRequested(
                &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut raw = PWSTR::null();
                    let allowed = args.Request()?.Uri(&mut raw).is_ok()
                        && url_policy::allowed(&take_pwstr(raw));
                    if !allowed {
                        let blocked = environment.CreateWebResourceResponse(
                            None,
                            403,
                            w!("Blocked by browser policy"),
                            w!("Content-Length: 0\r\nCache-Control: no-store"),
                        )?;
                        args.SetResponse(&blocked)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;

            let weak = Rc::downgrade(self);
            let block = NavigationStartingEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut raw = PWSTR::null();
                    if args.Uri(&mut raw).is_err() || !url_policy::allowed(&take_pwstr(raw)) {
                        args.SetCancel(true)?;
                        if let Some(browser) = weak.upgrade() {
                            browser.status(w!(
                                "Этот тип адреса не разрешён. Используй HTTP или HTTPS."
                            ));
                        }
                    }
                }
                Ok(())
            }));
            self.view.add_NavigationStarting(&block, &mut token)?;
            self.view.add_FrameNavigationStarting(&block, &mut token)?;
            self.view.add_NewWindowRequested(
                &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetHandled(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            self.view.add_PermissionRequested(
                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            self.view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
                &DownloadStartingEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetCancel(true)?;
                        args.SetHandled(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            self.view
                .cast::<ICoreWebView2_18>()?
                .add_LaunchingExternalUriScheme(
                    &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            self.view
                .cast::<ICoreWebView2_10>()?
                .add_BasicAuthenticationRequested(
                    &BasicAuthenticationRequestedEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            self.view
                .cast::<ICoreWebView2_5>()?
                .add_ClientCertificateRequested(
                    &ClientCertificateRequestedEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                            args.SetHandled(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;

            let weak = Rc::downgrade(self);
            self.view.add_SourceChanged(
                &SourceChangedEventHandler::create(Box::new(move |_, _| {
                    if let Some(browser) = weak.upgrade() {
                        browser.location();
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            self.view.add_HistoryChanged(
                &HistoryChangedEventHandler::create(Box::new(move |_, _| {
                    if let Some(browser) = weak.upgrade() {
                        browser.history();
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            self.view.add_NavigationCompleted(
                &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                    if let Some(browser) = weak.upgrade() {
                        browser.location();
                        browser.history();
                        let mut succeeded = BOOL(0);
                        if let Some(args) = args {
                            if args.IsSuccess(&mut succeeded).is_ok() && succeeded.as_bool() {
                                browser.status(NOTICE);
                            } else {
                                browser
                                    .status(w!("Страница не загрузилась или была заблокирована."));
                            }
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            self.view.add_ProcessFailed(
                &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                    if let (Some(browser), Some(args)) = (weak.upgrade(), args) {
                        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                        args.ProcessFailedKind(&mut kind)?;
                        if matches!(
                            kind,
                            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                                | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                        ) {
                            let _ = PostMessageW(
                                Some(browser.hwnd),
                                RENDERER_FAILED,
                                WPARAM(0),
                                LPARAM(0),
                            );
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;

            let hwnd = self.hwnd;
            self.controller.add_AcceleratorKeyPressed(
                &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
                        let mut key = 0;
                        args.VirtualKey(&mut key)?;
                        args.KeyEventKind(&mut kind)?;
                        if matches!(
                            kind,
                            COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                                | COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
                        ) && let Some(id) = shortcut(key)
                        {
                            args.SetHandled(true)?;
                            // Avoid re-entering WebView inside a synchronous accelerator callback.
                            PostMessageW(Some(hwnd), SHORTCUT, WPARAM(usize::from(id)), LPARAM(0))?;
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        }
        self.history();
        self.layout(true)
    }

    fn set_text(&self, hwnd: HWND, text: PCWSTR) {
        if self.alive.get() {
            unsafe {
                let _ = SetWindowTextW(hwnd, text);
            }
        }
    }
    fn status(&self, text: PCWSTR) {
        self.set_text(self.parts.status, text);
    }
    fn location(&self) {
        unsafe {
            if GetFocus() == self.parts.address {
                return;
            }
            let mut raw = PWSTR::null();
            if self.view.Source(&mut raw).is_ok() {
                let uri = take_pwstr(raw);
                if url_policy::allowed(&uri) {
                    let value = HSTRING::from(uri);
                    self.set_text(self.parts.address, PCWSTR(value.as_ptr()));
                }
            }
        }
    }
    fn history(&self) {
        unsafe {
            let (mut back, mut forward) = (BOOL(0), BOOL(0));
            let _ = self.view.CanGoBack(&mut back);
            let _ = self.view.CanGoForward(&mut forward);
            let _ = EnableWindow(self.parts.back, back.as_bool());
            let _ = EnableWindow(self.parts.forward, forward.as_bool());
        }
    }
    fn layout(&self, shown: bool) -> WinResult<()> {
        unsafe {
            if !shown {
                return self.controller.SetIsVisible(false);
            }
            let mut bounds = RECT::default();
            GetClientRect(self.hwnd, &mut bounds)?;
            let dpi = GetDpiForWindow(self.hwnd).max(96) as i32;
            let px = |n: i32| n * dpi / 96;
            let w = bounds.right;
            let go_x = (w - px(96)).max(px(250));
            let rows = [
                (self.parts.back, 8, 7, 43, 29),
                (self.parts.forward, 55, 7, 43, 29),
                (self.parts.reload, 102, 7, 43, 29),
                (self.parts.status, 8, 41, (w * 96 / dpi - 16).max(100), 18),
            ];
            for (p, x, y, w, h) in rows {
                MoveWindow(p, px(x), px(y), px(w), px(h), true)?;
            }
            MoveWindow(
                self.parts.address,
                px(151),
                px(7),
                (go_x - px(157)).max(px(80)),
                px(29),
                true,
            )?;
            MoveWindow(self.parts.go, go_x, px(7), px(88), px(29), true)?;
            bounds.top = px(64).min(bounds.bottom);
            self.controller.SetBounds(bounds)?;
            self.controller.SetIsVisible(true)
        }
    }
    fn navigate(&self) {
        let mut buffer = vec![0u16; 8194];
        let count = unsafe { GetWindowTextW(self.parts.address, &mut buffer) }.max(0) as usize;
        let typed = String::from_utf16_lossy(&buffer[..count]);
        let Some(address) = url_policy::address(&typed) else {
            self.status(w!(
                "Адрес не принят. Введи публичный адрес HTTP/HTTPS или поисковый запрос."
            ));
            return;
        };
        let address = HSTRING::from(address);
        self.status(w!("Открываю страницу…"));
        unsafe {
            if self.view.Navigate(PCWSTR(address.as_ptr())).is_err() {
                self.status(w!("Не удалось открыть этот адрес."));
            } else {
                let _ = self
                    .controller
                    .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
    }
    fn choose(&self, id: u16) {
        if !self.alive.get() {
            return;
        }
        unsafe {
            match id {
                BACK => {
                    let _ = self.view.GoBack();
                }
                FORWARD => {
                    let _ = self.view.GoForward();
                }
                RELOAD => {
                    let _ = self.view.Reload();
                }
                GO => self.navigate(),
                ADDR_FOCUS => {
                    let _ = SetFocus(Some(self.parts.address));
                    SendMessageW(
                        self.parts.address,
                        EM_SETSEL,
                        Some(WPARAM(0)),
                        Some(LPARAM(-1)),
                    );
                }
                _ => {}
            }
        }
    }
    fn close(&self) {
        if self.alive.replace(false) {
            unsafe {
                let _ = self.controller.Close();
                let _ = DestroyWindow(self.hwnd);
            }
        }
    }
}

extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        match msg {
            WM_DESTROY => {
                PostQuitMessage(0);
                return LRESULT(0);
            }
            WM_GETMINMAXINFO if lp.0 != 0 => {
                let min = &mut *(lp.0 as *mut MINMAXINFO);
                let dpi = GetDpiForWindow(hwnd).max(96) as i32;
                min.ptMinTrackSize.x = 512 * dpi / 96;
                min.ptMinTrackSize.y = 330 * dpi / 96;
                return LRESULT(0);
            }
            WM_DPICHANGED if lp.0 != 0 => {
                let r = *(lp.0 as *const RECT);
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    r.left,
                    r.top,
                    r.right - r.left,
                    r.bottom - r.top,
                    SWP_NOACTIVATE | SWP_NOZORDER,
                );
                return LRESULT(0);
            }
            _ => {}
        }
        let browser = BROWSER.with(|state| state.borrow().clone());
        if let Some(browser) = browser.filter(|p| p.hwnd == hwnd && p.alive.get()) {
            match msg {
                WM_COMMAND | SHORTCUT => browser.choose(wp.0 as u16),
                WM_SIZE => {
                    let _ = browser.layout(wp.0 != SIZE_MINIMIZED as usize);
                }
                WM_MOVE => {
                    let _ = browser.controller.NotifyParentWindowPositionChanged();
                }
                WM_CLOSE => browser.close(),
                RENDERER_FAILED => {
                    browser.status(w!("Веб-страница остановилась. Попробуй обновить её или открыть браузер заново."));
                }
                _ => return DefWindowProcW(hwnd, msg, wp, lp),
            }
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, msg, wp, lp)
    }
}

fn create_window() -> WinResult<(HWND, Parts)> {
    unsafe {
        let instance = HINSTANCE(GetModuleHandleW(None)?.0);
        let class = WNDCLASSW {
            hInstance: instance,
            lpfnWndProc: Some(wnd_proc),
            lpszClassName: BROWSER_CLASS,
            hIcon: LoadIconW(Some(instance), PCWSTR(101usize as *const u16))?,
            hCursor: LoadCursorW(None, IDC_ARROW)?,
            hbrBackground: HBRUSH((COLOR_WINDOW.0 as usize + 1) as *mut _),
            ..Default::default()
        };
        if RegisterClassW(&class) == 0 {
            return Err(Error::from_thread());
        }
        let mut work = RECT::default();
        SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some((&mut work as *mut RECT).cast()),
            Default::default(),
        )?;
        let dpi = GetDpiForSystem().max(96) as i32;
        let width = (1190 * dpi / 96).min(work.right - work.left);
        let height = (790 * dpi / 96).min(work.bottom - work.top);
        let hwnd = CreateWindowExW(
            WS_EX_CONTROLPARENT,
            BROWSER_CLASS,
            TITLE,
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
            work.left + (work.right - work.left - width) / 2,
            work.top + (work.bottom - work.top - height) / 2,
            width,
            height,
            None,
            None,
            Some(instance),
            None,
        )?;
        let font = GetStockObject(DEFAULT_GUI_FONT);
        let child = |id: u16, kind: PCWSTR, text: PCWSTR, style: WINDOW_STYLE| -> WinResult<HWND> {
            let handle = CreateWindowExW(
                Default::default(),
                kind,
                text,
                WS_CHILD | WS_VISIBLE | style,
                0,
                0,
                1,
                1,
                Some(hwnd),
                Some(HMENU(usize::from(id) as *mut _)),
                Some(instance),
                None,
            )?;
            SendMessageW(
                handle,
                WM_SETFONT,
                Some(WPARAM(font.0 as usize)),
                Some(LPARAM(0)),
            );
            Ok(handle)
        };
        let buttons = w!("BUTTON");
        let parts = Parts {
            back: child(BACK, buttons, w!("←"), WS_TABSTOP)?,
            forward: child(FORWARD, buttons, w!("→"), WS_TABSTOP)?,
            reload: child(RELOAD, buttons, w!("↻"), WS_TABSTOP)?,
            address: child(
                ADDRESS,
                w!("EDIT"),
                PCWSTR::null(),
                WS_TABSTOP | WS_BORDER | WINDOW_STYLE(ES_AUTOHSCROLL as u32),
            )?,
            go: child(GO, buttons, w!("Открыть"), WS_TABSTOP)?,
            status: child(STATUS, w!("STATIC"), NOTICE, Default::default())?,
        };
        SendMessageW(parts.address, EM_LIMITTEXT, Some(WPARAM(8192)), None);
        SendMessageW(
            parts.address,
            EM_SETCUEBANNER,
            Some(WPARAM(1)),
            Some(LPARAM(w!("Адрес сайта или запрос • DuckDuckGo").as_ptr() as isize)),
        );
        Ok((hwnd, parts))
    }
}
fn message_loop(browser: &Browser) -> WinResult<()> {
    unsafe {
        let mut msg = MSG::default();
        loop {
            match GetMessageW(&mut msg, None, 0, 0).0 {
                -1 => return Err(Error::from_thread()),
                0 => return Ok(()),
                _ => {
                    if matches!(msg.message, WM_KEYDOWN | WM_SYSKEYDOWN) {
                        if msg.hwnd == browser.parts.address
                            && msg.wParam.0 == usize::from(VK_RETURN.0)
                        {
                            browser.choose(GO);
                            continue;
                        }
                        if let Some(id) = shortcut(msg.wParam.0 as u32) {
                            browser.choose(id);
                            continue;
                        }
                    }
                    if !IsDialogMessageW(browser.hwnd, &msg).as_bool() {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }
            }
        }
    }
}
fn standalone(profile: &Path) -> Result<(), String> {
    let (hwnd, parts) =
        create_window().map_err(|e| format!("Не удалось создать окно браузера: {e}"))?;
    let browser = (|| {
        let (environment, controller) = init_browser(hwnd, profile)?;
        let view = unsafe { controller.CoreWebView2() }.map_err(|e| e.to_string())?;
        let browser = Rc::new(Browser {
            hwnd,
            parts,
            view,
            controller,
            alive: Cell::new(true),
        });
        if let Err(e) = browser.configure(&environment) {
            browser.close();
            return Err(format!(
                "Защищённый режим браузера недоступен. Обнови WebView2 Runtime. {e}"
            ));
        }
        Ok(browser)
    })();
    let browser = match browser {
        Ok(b) => b,
        Err(e) => {
            unsafe {
                let _ = DestroyWindow(hwnd);
            }
            return Err(e);
        }
    };
    BROWSER.with(|state| state.replace(Some(Rc::clone(&browser))));
    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = UpdateWindow(hwnd);
    }
    browser.choose(ADDR_FOCUS);
    let status =
        message_loop(&browser).map_err(|e| format!("Окно браузера завершилось с ошибкой: {e}"));
    browser.close();
    BROWSER.with(|state| state.take());
    status
}
pub fn run() -> Result<(), String> {
    let profile = TempProfile::new()?;
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;
    }
    let result = standalone(&profile.0);
    unsafe {
        CoUninitialize();
    }
    result
}
