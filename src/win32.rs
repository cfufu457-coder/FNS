//! Windows x64 desktop host. COM objects and window state stay on the single
//! apartment thread. No WebView callback opens a nested modal message pump.
use crate::{Action, App, HTML, browser_win, data_root, event, loader};
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    ffi::OsString,
    os::windows::ffi::OsStringExt,
    path::PathBuf,
    rc::Rc,
    sync::mpsc,
    time::{Duration, Instant},
};
use webview2_com::{
    CreateCoreWebView2ControllerCompletedHandler, CreateCoreWebView2EnvironmentCompletedHandler,
    DownloadStartingEventHandler, ExecuteScriptCompletedHandler,
    LaunchingExternalUriSchemeEventHandler, Microsoft::Web::WebView2::Win32::*,
    NavigationStartingEventHandler, NewWindowRequestedEventHandler,
    PermissionRequestedEventHandler, ProcessFailedEventHandler, WebMessageReceivedEventHandler,
    WebResourceRequestedEventHandler, take_pwstr,
};
use windows::{
    Win32::{
        Foundation::{COLORREF, E_POINTER, HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::{Dwm::*, Gdi::*},
        System::{
            Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize},
            LibraryLoader::GetModuleHandleW,
        },
        UI::{
            Controls::Dialogs::*,
            HiDpi::*,
            Shell::{SHCreateMemStream, ShellExecuteW},
            WindowsAndMessaging::*,
        },
    },
    core::{Error, HSTRING, Interface, PCWSTR, PWSTR, Result as WinResult, w},
};

const POLL: usize = 1;
const ACTIONS: u32 = WM_APP + 1;
const LOST_RENDERER: u32 = WM_APP + 2;
const TITLE: PCWSTR = w!("FNS");
const CLASS: PCWSTR = w!("FNS.Rust.Desktop");
const HOME_URL: &str = "https://workspace.fns.invalid/index.html";

thread_local! {
    // One workspace and one native top-level window per process. Clone the
    // Rc before calling Win32: some Win32 calls re-enter the window procedure.
    static HOST: RefCell<Option<Rc<Host>>> = const { RefCell::new(None) };
}

struct Host {
    hwnd: HWND,
    app: RefCell<App>,
    control: ICoreWebView2Controller,
    view: ICoreWebView2,
    actions: RefCell<VecDeque<Action>>,
    closing: Cell<Option<Instant>>,
    dialog: Cell<bool>,
    alive: Cell<bool>,
}

fn init_browser(hwnd: HWND, profile: PathBuf) -> webview2_com::Result<ICoreWebView2Controller> {
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
        Box::new(move |handle| loader::create_environment(&profile, &handle).map_err(Into::into)),
        Box::new(move |result, environment| {
            result?;
            let _ = tx.send(environment);
            Ok(())
        }),
    )?;
    let environment = rx
        .recv()
        .ok()
        .flatten()
        .ok_or_else(|| Error::from_hresult(E_POINTER))?;
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
        Box::new(move |handle| unsafe {
            environment
                .CreateCoreWebView2Controller(hwnd, &handle)
                .map_err(Into::into)
        }),
        Box::new(move |result, controller| {
            result?;
            let _ = tx.send(controller);
            Ok(())
        }),
    )?;
    rx.recv()
        .ok()
        .flatten()
        .ok_or_else(|| Error::from_hresult(E_POINTER).into())
}

fn script(view: &ICoreWebView2, code: &str) -> WinResult<()> {
    // ExecuteScript schedules work in the child process. Do not wait for
    // completion from inside a WebView callback (STA reentrancy).
    unsafe { view.ExecuteScript(&HSTRING::from(code), None) }
}

impl Host {
    fn configure(self: &Rc<Self>) -> WinResult<()> {
        // The controller is attached to our HWND and all callbacks below are
        // invoked by WebView2 on this same UI thread, not the storage thread.
        unsafe {
            let view = &self.view;
            let settings = view.Settings()?;
            settings.SetIsWebMessageEnabled(true)?;
            settings.SetAreHostObjectsAllowed(false)?;
            settings.SetIsStatusBarEnabled(false)?;
            settings.SetAreDevToolsEnabled(false)?;
            settings.SetAreDefaultContextMenusEnabled(false)?;
            settings.SetIsZoomControlEnabled(false)?;
            settings.SetIsBuiltInErrorPageEnabled(false)?;
            if let Ok(s) = settings.cast::<ICoreWebView2Settings3>() {
                s.SetAreBrowserAcceleratorKeysEnabled(false)?;
            }
            if let Ok(s) = settings.cast::<ICoreWebView2Settings4>() {
                s.SetIsPasswordAutosaveEnabled(false)?;
                s.SetIsGeneralAutofillEnabled(false)?;
            }
            if let Ok(s) = settings.cast::<ICoreWebView2Settings5>() {
                s.SetIsPinchZoomEnabled(false)?;
            }
            if let Ok(s) = settings.cast::<ICoreWebView2Settings6>() {
                s.SetIsSwipeNavigationEnabled(false)?;
            }
            if let Ok(control) = self.control.cast::<ICoreWebView2Controller2>() {
                control.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR::default())?;
            }
            let mut token = 0;
            // Serve only the embedded application document. The reserved
            // .invalid origin has no public DNS endpoint. Do not mount any
            // files, share an origin with the browser, or start a web server.
            let environment = view.cast::<ICoreWebView2_2>()?.Environment()?;
            let document = SHCreateMemStream(Some(HTML.as_bytes()))
                .ok_or_else(|| Error::from_hresult(E_POINTER))?;
            let page = environment.CreateWebResourceResponse(
                &document,
                200,
                w!("OK"),
                w!("Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff"),
            )?;
            let denied = environment.CreateWebResourceResponse(
                None,
                403,
                w!("Forbidden"),
                w!("Content-Type: text/plain; charset=utf-8\r\nCache-Control: no-store"),
            )?;
            if let Ok(v22) = view.cast::<ICoreWebView2_22>() {
                v22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                    w!("*"),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                )?;
            } else {
                view.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
            }
            let served = Rc::new(Cell::new(false));
            let did_serve = Rc::clone(&served);
            view.add_WebResourceRequested(
                &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    // Install the denial response first. Any failed metadata
                    // read keeps the denial, not a network request.
                    args.SetResponse(&denied)?;
                    let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
                    args.ResourceContext(&mut context)?;
                    if did_serve.get() || context != COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                        return Ok(());
                    }
                    let request = args.Request()?;
                    let mut uri = PWSTR::null();
                    request.Uri(&mut uri)?;
                    if take_pwstr(uri) != HOME_URL {
                        return Ok(());
                    }
                    let mut method = PWSTR::null();
                    request.Method(&mut method)?;
                    if take_pwstr(method) == "GET" {
                        args.SetResponse(&page)?;
                        did_serve.set(true);
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            // No later page (even this same page) can replace the app.
            let mut first = true;
            view.add_NavigationStarting(
                &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut uri = PWSTR::null();
                        let allowed =
                            first && args.Uri(&mut uri).is_ok() && take_pwstr(uri) == HOME_URL;
                        if allowed {
                            first = false;
                        } else {
                            args.SetCancel(true)?;
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            view.add_FrameNavigationStarting(
                &NavigationStartingEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetCancel(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            view.add_NewWindowRequested(
                &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetHandled(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            view.add_PermissionRequested(
                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            if let Ok(v4) = view.cast::<ICoreWebView2_4>() {
                v4.add_DownloadStarting(
                    &DownloadStartingEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                            args.SetHandled(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            }
            if let Ok(v18) = view.cast::<ICoreWebView2_18>() {
                v18.add_LaunchingExternalUriScheme(
                    &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            }
            let weak = Rc::downgrade(self);
            view.add_WebMessageReceived(
                &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                    let (Some(host), Some(args)) = (weak.upgrade(), args) else {
                        return Ok(());
                    };
                    if !host.alive.get() {
                        return Ok(());
                    }
                    let mut uri = PWSTR::null();
                    args.Source(&mut uri)?;
                    if !served.get() || take_pwstr(uri) != HOME_URL {
                        return Ok(());
                    }
                    let mut text = PWSTR::null();
                    if args.TryGetWebMessageAsString(&mut text).is_ok() {
                        let action = host.app.borrow_mut().receive(&take_pwstr(text));
                        if !matches!(action, Action::None) {
                            host.actions.borrow_mut().push_back(action);
                            let _ = PostMessageW(Some(host.hwnd), ACTIONS, WPARAM(0), LPARAM(0));
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            view.add_ProcessFailed(
                &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                    if let (Some(host), Some(args)) = (weak.upgrade(), args) {
                        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                        args.ProcessFailedKind(&mut kind)?;
                        if host.alive.get()
                            && matches!(
                                kind,
                                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                                    | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                            )
                        {
                            let _ =
                                PostMessageW(Some(host.hwnd), LOST_RENDERER, WPARAM(0), LPARAM(0));
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            self.resize(true)?;
            view.Navigate(&HSTRING::from(HOME_URL))?;
        }
        Ok(())
    }

    fn resize(&self, visible: bool) -> WinResult<()> {
        unsafe {
            let mut rect = RECT::default();
            GetClientRect(self.hwnd, &mut rect)?;
            let board_visible = match browser_win::resize(&mut rect, visible) {
                Ok(show) => show,
                Err(_) => {
                    // A broken child must not strand the user without a board.
                    browser_win::shutdown();
                    GetClientRect(self.hwnd, &mut rect)?;
                    visible
                }
            };
            if board_visible && rect.right > 0 && rect.bottom > 0 {
                self.control.SetBounds(rect)?;
            }
            self.control.SetIsVisible(board_visible)
        }
    }

    fn dismiss_browser(&self) {
        browser_win::shutdown();
        unsafe {
            let visible = !IsIconic(self.hwnd).as_bool();
            let _ = self.resize(visible);
            if visible {
                let _ = self
                    .control
                    .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
    }

    fn handle(&self) {
        for _ in 0..32 {
            if !self.alive.get() {
                return;
            }
            let action = self.actions.borrow_mut().pop_front();
            match action {
                None => break,
                Some(Action::None) => {}
                Some(Action::Eval(js)) => {
                    let _ = script(&self.view, &js);
                }
                Some(Action::Top(value)) => unsafe {
                    let z = if value { HWND_TOPMOST } else { HWND_NOTOPMOST };
                    let _ = SetWindowPos(
                        self.hwnd,
                        Some(z),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                    );
                },
                Some(Action::Opacity(value)) => window_opacity(self.hwnd, value),
                Some(Action::CancelClose) => self.closing.set(None),
                Some(Action::OpenFontCatalog) => unsafe {
                    let _ = ShellExecuteW(
                        Some(self.hwnd),
                        w!("open"),
                        w!("https://fonts.google.com/"),
                        PCWSTR::null(),
                        PCWSTR::null(),
                        SW_SHOWNORMAL,
                    );
                },
                Some(Action::OpenCreatorTwitch) => unsafe {
                    let _ = ShellExecuteW(
                        Some(self.hwnd),
                        w!("open"),
                        w!("https://www.twitch.tv/cfufix_ktf"),
                        PCWSTR::null(),
                        PCWSTR::null(),
                        SW_SHOWNORMAL,
                    );
                },
                Some(Action::Autostart { id, change }) => {
                    let result = crate::autostart::request(change);
                    self.app.borrow_mut().platform_result(id, result);
                }
                Some(Action::Speak { id, text, locale }) => {
                    drop((text, locale)); // Desktop local speech is selected in its WebView.
                    self.app
                        .borrow_mut()
                        .platform_result(id, Ok(serde_json::Value::Bool(false)));
                }
                Some(Action::OpenBrowser) => {
                    if self.closing.get().is_none() {
                        match browser_win::open(self.hwnd) {
                            Ok(()) => {
                                let _ = self.resize(unsafe { !IsIconic(self.hwnd).as_bool() });
                                browser_win::focus_address();
                                // Ask only the trusted FNS document, never a remote site.
                                let paint = browser_win::palette_sink();
                                let done = ExecuteScriptCompletedHandler::create(Box::new(
                                    move |result, raw| {
                                        if result.is_ok()
                                            && raw.len() <= 80
                                            && let Ok(colors) =
                                                serde_json::from_str::<[String; 3]>(&raw)
                                        {
                                            paint(colors);
                                        }
                                        Ok(())
                                    },
                                ));
                                unsafe {
                                    let _ = self.view.ExecuteScript(
                                        w!("window.fnsDesign?.browserPalette?.()"),
                                        &done,
                                    );
                                }
                            }
                            Err(e) => alert(&format!("Не удалось открыть браузер FNS: {e}")),
                        }
                    }
                }
                Some(Action::ReadBrowserPhoto { id }) => {
                    self.app
                        .borrow_mut()
                        .platform_result(id, Ok(serde_json::Value::Null));
                }
                Some(Action::OpenExactAlarmSettings) => {}
                Some(Action::Reminders { id, alarms }) => {
                    drop(alarms); // Desktop reminders are delivered by the open window.
                    self.app.borrow_mut().reminders_result(
                        id,
                        Ok(serde_json::json!({"available": false, "exact": false})),
                    );
                }

                Some(Action::Close) => {
                    self.close();
                    return;
                }
                Some(Action::Export { id, name, bytes }) => {
                    // This runs from a private window message, never in COM.
                    if self.dialog.replace(true) {
                        self.app.borrow_mut().export_to(id, None, bytes);
                        continue;
                    }
                    let selected = save_dialog(self.hwnd, &name);
                    self.dialog.set(false);
                    self.app.borrow_mut().export_to(id, selected, bytes);
                }
            }
        }
        for _ in 0..32 {
            if !self.alive.get() {
                return;
            }
            let Some(js) = self.app.borrow_mut().next_reply() else {
                break;
            };
            let _ = script(&self.view, &js);
        }
        let mut queued = false;
        for _ in 0..32 {
            let action = self.app.borrow_mut().next_action();
            let Some(action) = action else {
                break;
            };
            self.actions.borrow_mut().push_back(action);
            queued = true;
        }
        if queued && self.alive.get() {
            unsafe {
                let _ = PostMessageW(Some(self.hwnd), ACTIONS, WPARAM(0), LPARAM(0));
            }
        }
    }

    fn request_close(&self) {
        if self.dialog.get() || !self.alive.get() {
            return;
        }
        // The board may need to show a save/recovery prompt before shutdown.
        self.dismiss_browser();
        if !self.app.borrow().is_ready() {
            self.close();
            return;
        }
        if let Some(start) = self.closing.get() {
            if start.elapsed() < Duration::from_secs(15) {
                return;
            }
            let choice = unsafe {
                MessageBoxW(
                    Some(self.hwnd),
                    w!(
                        "FNS не ответила на запрос сохранения. Закрыть с риском потери последних изменений?"
                    ),
                    TITLE,
                    MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2,
                )
            };
            if choice == IDYES {
                self.close();
            } else {
                self.closing.set(None);
            }
        } else {
            self.closing.set(Some(Instant::now()));
            let _ = script(&self.view, &event("close"));
        }
    }

    fn close(&self) {
        if self.alive.replace(false) {
            unsafe {
                browser_win::shutdown();
                let _ = KillTimer(Some(self.hwnd), POLL);
                let _ = self.control.Close();
                let _ = DestroyWindow(self.hwnd);
            }
        }
    }
}

fn save_dialog(hwnd: HWND, name: &str) -> Option<PathBuf> {
    let (filter, suffix) = match name.rsplit_once('.').map(|(_, ext)| ext) {
        Some("pdf") => (w!("PDF (*.pdf)\0*.pdf\0"), w!("pdf")),
        Some("docx") => (w!("Word (*.docx)\0*.docx\0"), w!("docx")),
        Some("pptx") => (w!("PowerPoint (*.pptx)\0*.pptx\0"), w!("pptx")),
        Some("md") => (w!("Markdown (*.md)\0*.md\0"), w!("md")),
        Some("txt") => (w!("Text (*.txt)\0*.txt\0"), w!("txt")),
        _ => (w!("FNS / JSON (*.json)\0*.json\0"), w!("json")),
    };
    let mut buffer = vec![0u16; 32_768];
    for (out, ch) in buffer.iter_mut().zip(name.encode_utf16()) {
        *out = ch;
    }
    let mut dialog = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: hwnd,
        lpstrFilter: filter,
        nFilterIndex: 1,
        lpstrFile: PWSTR(buffer.as_mut_ptr()),
        nMaxFile: buffer.len() as u32,
        lpstrDefExt: suffix,
        Flags: OFN_EXPLORER
            | OFN_NOCHANGEDIR
            | OFN_PATHMUSTEXIST
            | OFN_OVERWRITEPROMPT
            | OFN_NOREADONLYRETURN,
        ..Default::default()
    };
    unsafe {
        if !GetSaveFileNameW(&mut dialog).as_bool() {
            if CommDlgExtendedError().0 != 0 {
                let _ = MessageBoxW(
                    Some(hwnd),
                    w!("Не удалось открыть окно сохранения файла."),
                    TITLE,
                    MB_OK | MB_ICONERROR,
                );
            }
            return None;
        }
    }
    let end = buffer.iter().position(|v| *v == 0)?;
    Some(PathBuf::from(OsString::from_wide(&buffer[..end])))
}

fn transparent_client(hwnd: HWND) {
    // Enable per-pixel DWM composition for the transparent WebView client.
    // Do not request acrylic or a tinted backdrop. Release our region after
    // DWM takes a copy; desktop blur itself is not guaranteed by Windows.
    unsafe {
        let region = CreateRectRgn(0, 0, -1, -1);
        let blur = DWM_BLURBEHIND {
            dwFlags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
            fEnable: true.into(),
            hRgnBlur: region,
            ..Default::default()
        };
        let _ = DwmEnableBlurBehindWindow(hwnd, &blur);
        let _ = DeleteObject(region.into());
    }
}

fn window_opacity(hwnd: HWND, value: f64) {
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let layer = WS_EX_LAYERED.0 as isize;
        if value < 1.0 {
            if style & layer == 0 {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | layer);
            }
            let alpha = (value.clamp(0.12, 1.0) * 255.0).round() as u8;
            let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), alpha, LWA_ALPHA);
        } else if style & layer != 0 {
            // Return to DWM composition when focused: the background slider
            // affects only the CSS layers, never the active text or buttons.
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style & !layer);
            transparent_client(hwnd);
            let _ = RedrawWindow(
                Some(hwnd),
                None,
                None,
                RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
            );
        }
    }
}

extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    // SAFETY: hwnd and message-specific buffers are supplied by Windows.
    // WM_GETMINMAXINFO and WM_DPICHANGED are read only for these messages.
    unsafe {
        match msg {
            WM_DESTROY => {
                PostQuitMessage(0);
                return LRESULT(0);
            }
            WM_GETMINMAXINFO if lp.0 != 0 => {
                let min = &mut *(lp.0 as *mut MINMAXINFO);
                let scale = GetDpiForWindow(hwnd).max(96) as i32;
                min.ptMinTrackSize.x = (900 * scale / 96).min(GetSystemMetrics(SM_CXSCREEN));
                min.ptMinTrackSize.y = (600 * scale / 96).min(GetSystemMetrics(SM_CYSCREEN));
                return LRESULT(0);
            }
            WM_DPICHANGED if lp.0 != 0 => {
                let suggested = *(lp.0 as *const RECT);
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    suggested.left,
                    suggested.top,
                    suggested.right - suggested.left,
                    suggested.bottom - suggested.top,
                    SWP_NOACTIVATE | SWP_NOZORDER,
                );
                return LRESULT(0);
            }
            _ => {}
        }
        let current = HOST.with(|slot| slot.borrow().clone());
        if let Some(host) = current.filter(|h| h.hwnd == hwnd && h.alive.get()) {
            match msg {
                ACTIONS => {
                    host.handle();
                    return LRESULT(0);
                }
                WM_TIMER if wp.0 == POLL => {
                    host.handle();
                    return LRESULT(0);
                }
                browser_win::DISMISS if browser_win::matches_pane(wp) => {
                    host.dismiss_browser();
                    return LRESULT(0);
                }
                browser_win::RELAYOUT if browser_win::matches_pane(wp) => {
                    let _ = host.resize(!IsIconic(hwnd).as_bool());
                    return LRESULT(0);
                }
                WM_ACTIVATE => {
                    let name = if wp.0 & 0xffff == WA_INACTIVE as usize {
                        "blur"
                    } else {
                        "focus"
                    };
                    let _ = script(&host.view, &event(name));
                }
                WM_SETFOCUS if browser_win::focus_if_full() => return LRESULT(0),
                WM_SETFOCUS => {
                    let _ = host
                        .control
                        .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                    return LRESULT(0);
                }
                WM_SIZE => {
                    let _ = host.resize(wp.0 != SIZE_MINIMIZED as usize);
                    return LRESULT(0);
                }
                WM_MOVE => {
                    browser_win::notify_move();
                    let _ = host.control.NotifyParentWindowPositionChanged();
                }
                WM_CLOSE => {
                    host.request_close();
                    return LRESULT(0);
                }
                LOST_RENDERER => {
                    host.close();
                    alert(
                        "WebView2 завершил работу. Открой FNS снова. Последние несохранённые правки могли потеряться.",
                    );
                    return LRESULT(0);
                }
                _ => {}
            }
        }
        DefWindowProcW(hwnd, msg, wp, lp)
    }
}

fn create_window() -> WinResult<HWND> {
    unsafe {
        let instance = HINSTANCE(GetModuleHandleW(None)?.0);
        let class = WNDCLASSW {
            hInstance: instance,
            lpfnWndProc: Some(wnd_proc),
            lpszClassName: CLASS,
            hIcon: LoadIconW(Some(instance), PCWSTR(101usize as *const u16))?,
            hCursor: LoadCursorW(None, IDC_ARROW)?,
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
        let width = (1440 * dpi / 96).min(work.right - work.left);
        let height = (920 * dpi / 96).min(work.bottom - work.top);
        let left = work.left + (work.right - work.left - width) / 2;
        let top = work.top + (work.bottom - work.top - height) / 2;
        CreateWindowExW(
            Default::default(),
            CLASS,
            TITLE,
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
            left,
            top,
            width,
            height,
            None,
            None,
            Some(instance),
            None,
        )
    }
}

fn message_loop() -> WinResult<()> {
    let mut msg = MSG::default();
    unsafe {
        loop {
            match GetMessageW(&mut msg, None, 0, 0).0 {
                -1 => return Err(Error::from_thread()),
                0 => return Ok(()),
                _ if browser_win::translate(&msg) => continue,
                _ => {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
        }
    }
}

fn desktop(app: App) -> Result<(), String> {
    let profile = data_root()?.join("WebView2");
    let hwnd = create_window().map_err(|e| format!("Не удалось создать окно FNS: {e}"))?;
    transparent_client(hwnd);
    let control = init_browser(hwnd, profile).map_err(|e| {
        format!(
            "Не удалось запустить Microsoft Edge WebView2 Runtime.\n\
            Установи или обнови его с официального сайта Microsoft и открой FNS снова:\n\
            https://developer.microsoft.com/microsoft-edge/webview2/\n\n{e}"
        )
    })?;
    let view = unsafe { control.CoreWebView2() }.map_err(|e| e.to_string())?;
    let host = Rc::new(Host {
        hwnd,
        app: RefCell::new(app),
        control,
        view,
        actions: RefCell::new(VecDeque::new()),
        closing: Cell::new(None),
        dialog: Cell::new(false),
        alive: Cell::new(true),
    });
    HOST.with(|slot| slot.replace(Some(Rc::clone(&host))));
    let result = (|| -> WinResult<()> {
        host.configure()?;
        unsafe {
            if SetTimer(Some(hwnd), POLL, 40, None) == 0 {
                return Err(Error::from_thread());
            }
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = UpdateWindow(hwnd);
        }
        message_loop()
    })();
    host.close();
    HOST.with(|slot| slot.take());
    result.map_err(|e| format!("Не удалось открыть интерфейс FNS: {e}"))
}

pub fn run(app: App) -> Result<(), String> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;
    }
    let result = desktop(app);
    unsafe {
        CoUninitialize();
    }
    result
}

pub fn alert(message: &str) {
    unsafe {
        let _ = MessageBoxW(None, &HSTRING::from(message), TITLE, MB_OK | MB_ICONERROR);
    }
}
