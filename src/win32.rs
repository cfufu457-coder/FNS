//! Windows x64 desktop host. COM objects and window state stay on the single
//! apartment thread. No WebView callback opens a nested modal message pump.
use crate::desktop_window::{Close, WindowsSurface, attempt, desktop_status, fit, glass_status};
use crate::{Action, App, HTML, browser_win, data_root, event, loader, win_clipboard, win_fonts};
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    ffi::OsString,
    os::windows::ffi::OsStringExt,
    path::PathBuf,
    rc::Rc,
    sync::mpsc,
    time::Instant,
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
            Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW},
            Controls::{Dialogs::*, MARGINS},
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
    glass_requested: Cell<bool>,
    desktop_requested: Cell<bool>,
    browser_opening: Cell<bool>,
    surface_syncing: Cell<bool>,
    opacity_requested: Cell<f64>,
    surface: Cell<WindowsSurface>,
    dialog: Cell<bool>,
    alive: Cell<bool>,
    clipboard: RefCell<win_clipboard::Reader>,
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
            self.refresh_surface();
            let mut token = 0;
            browser_win::install_board_cycle(&self.control, &mut token)?;
            // Serve only the embedded application document. The reserved
            // .invalid origin has no public DNS endpoint. Do not mount any
            // files, share an origin with the browser, or start a web server.
            let environment = view.cast::<ICoreWebView2_2>()?.Environment()?;
            let document = SHCreateMemStream(Some(crate::modules::document(HTML).as_bytes()))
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
            let assets = self.app.borrow().binary.clone();
            let note_media = self.app.borrow().note_media.clone();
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
                    let request = args.Request()?;
                    let mut uri = PWSTR::null(); request.Uri(&mut uri)?;
                    let uri = take_pwstr(uri);
                    let mut method = PWSTR::null(); request.Method(&mut method)?;
                    if take_pwstr(method) != "GET" {return Ok(())}
                    if context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE && did_serve.get()
                        && let Some(path)=uri.strip_prefix("https://workspace.fns.invalid/")
                        && let Some(bytes)=assets.image(path) {
                        let stream=SHCreateMemStream(Some(&bytes)).ok_or_else(|| Error::from_hresult(E_POINTER))?;
                        let png=environment.CreateWebResourceResponse(&stream,200,w!("OK"),w!("Content-Type: image/png\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff"))?;
                        args.SetResponse(&png)?; return Ok(())
                    }
                    if context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA && did_serve.get()
                        && let Some(path) = uri.strip_prefix("https://workspace.fns.invalid/")
                        && let Some(media) = note_media.open(path)
                    {
                        let headers = request.Headers()?;
                        let mut range = PWSTR::null();
                        let range = headers.GetHeader(w!("Range"), &mut range).is_ok()
                            .then(|| take_pwstr(range));
                        let len = media.len;
                        let Some(span) = crate::note_media::ByteSpan::parse(range.as_deref(), len) else {
                            let h = HSTRING::from(format!("Content-Range: bytes */{len}\r\nCache-Control: no-store"));
                            args.SetResponse(&environment.CreateWebResourceResponse(
                                None, 416, w!("Range Not Satisfiable"), &h
                            )?)?;
                            return Ok(());
                        };
                        let mime = media.mime;
                        if let Some(bytes) = media.read(span) {
                            let stream = SHCreateMemStream(Some(&bytes))
                                .ok_or_else(|| Error::from_hresult(E_POINTER))?;
                            let range = if span.partial {
                                format!("\r\nContent-Range: {}", span.content_range(len))
                            } else { String::new() };
                            let headers = HSTRING::from(format!(
                                "Content-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff{range}",
                                bytes.len()
                            ));
                            let (status, reason) = if span.partial {
                                (206, w!("Partial Content"))
                            } else {
                                (200, w!("OK"))
                            };
                            let response = environment.CreateWebResourceResponse(
                                &stream, status, reason, &headers
                            )?;
                            args.SetResponse(&response)?;
                        }
                        return Ok(());
                    }
                    if !did_serve.get() && context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT && uri == HOME_URL {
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
                    self.refresh_surface();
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
        if browser_win::is_open() {
            browser_win::shutdown();
            self.refresh_surface();
        }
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

    // Keep requests separate from applied state: a failed/hidden browser is
    // still a GDI child, and a theme can change while the split pane is open.
    fn sync_surface(&self, force: bool) -> bool {
        // Win32/DWM setters can synchronously re-enter the window procedure.
        // Do not process another IPC request against a half-applied surface.
        if self.surface_syncing.replace(true) {
            return false;
        }
        let browser = self.browser_opening.get() || browser_win::is_open();
        let supported = !crate::desktop_window::OPAQUE_BOARD_SURFACE && can_compose();
        let mut next = WindowsSurface::plan(
            self.glass_requested.get(),
            self.desktop_requested.get(),
            self.opacity_requested.get(),
            browser,
            supported,
        );
        let old = self.surface.get();
        if force || old != next {
            let restored = window_opacity(self.hwnd, next.opacity);
            if force || restored || old.glass != next.glass || old.desktop != next.desktop {
                if !apply_surface(self.hwnd, &self.control, old, next) {
                    next = WindowsSurface::OPAQUE;
                }
            }
            self.surface.set(next);
        }
        self.surface_syncing.set(false);
        !browser && supported && (!self.glass_requested.get() || next.glass)
    }

    fn refresh_surface(&self) {
        let before = self.surface.get();
        self.sync_surface(true);
        let after = self.surface.get();
        if before.glass != after.glass || before.desktop != after.desktop {
            let _ = script(&self.view, &event("glassChanged"));
        }
    }

    fn handle(&self) {
        if self.surface_syncing.get() || self.browser_opening.get() {
            return; // the regular timer also drains pending messages
        }
        if let Some((id, photo)) = self.clipboard.borrow_mut().completion() {
            self.app.borrow_mut().platform_result(
                id,
                Ok(photo.map_or(serde_json::Value::Null, serde_json::Value::String)),
            );
        }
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
                Some(Action::Opacity(value)) => {
                    self.opacity_requested.set(value);
                    self.sync_surface(false);
                }
                Some(Action::Glass {
                    id,
                    enabled,
                    blur,
                    desktop,
                }) => {
                    // Windows controls its own blur radius. The renderer
                    // separately uses this value for the panels inside FNS.
                    let _ = blur;
                    self.glass_requested.set(enabled);
                    self.desktop_requested.set(desktop);
                    let supported = self.sync_surface(false);
                    let status = if desktop {
                        desktop_status(enabled && supported && self.surface.get().desktop)
                    } else {
                        glass_status(enabled, supported)
                    };
                    self.app.borrow_mut().platform_result(id, Ok(status));
                }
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
                Some(Action::ListSystemFonts { id }) => {
                    let fonts = if self.closing.get().is_none() {
                        win_fonts::list(self.hwnd)
                    } else {
                        Vec::new()
                    };
                    self.app
                        .borrow_mut()
                        .platform_result(id, Ok(serde_json::json!(fonts)));
                }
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
                        // Revoke the backdrop BEFORE CreateWindowEx can
                        // paint any native browser controls. Keep the latest
                        // board preference and restore it on failure/close.
                        self.browser_opening.set(true);
                        self.refresh_surface();
                        let opened = browser_win::open(self.hwnd);
                        self.browser_opening.set(false);
                        if !browser_win::is_open() {
                            self.refresh_surface();
                        }
                        let _ = self.resize(unsafe { !IsIconic(self.hwnd).as_bool() });
                        match opened {
                            Ok(()) => {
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
                    // This command can only come from the trusted workspace
                    // WebView. The foreground check also prevents reads
                    // from an inactive note window. Websites get neither a
                    // host-object channel nor a clipboard permission grant.
                    if self.closing.get().is_some()
                        || unsafe { GetForegroundWindow() } != self.hwnd
                        || self.clipboard.borrow_mut().request(id).is_err()
                    {
                        self.app
                            .borrow_mut()
                            .platform_result(id, Ok(serde_json::Value::Null));
                    }
                }
                Some(Action::OpenExactAlarmSettings) => {}
                Some(Action::PickCanvasProject { id, request, generation }) => {
                    let selected = if self.closing.get().is_some() || self.dialog.replace(true) {
                        None
                    } else {
                        let path = open_ora(self.hwnd);
                        self.dialog.set(false);
                        path
                    };
                    self.app.borrow_mut().canvas_project_from(id, request, generation, selected);
                }
                Some(Action::PickNoteVideo { id }) => {
                    if self.closing.get().is_some() || self.dialog.replace(true) {
                        self.app.borrow_mut().note_video_from(id, None);
                        continue;
                    }
                    let selected = open_note_video(self.hwnd);
                    self.dialog.set(false);
                    self.app.borrow_mut().note_video_from(id, selected);
                }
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
        let now = Instant::now();
        match attempt(self.closing.get(), now) {
            Close::Wait => return,
            Close::RequestSave => {
                self.closing.set(Some(now));
                let _ = script(&self.view, &event("close"));
            }
            Close::Confirm => {
                self.dialog.set(true);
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
                self.dialog.set(false);
                if choice == IDYES {
                    self.close();
                } else {
                    self.closing.set(None);
                }
            }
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
        Some("ora") => (w!("OpenRaster (*.ora)\0*.ora\0"), w!("ora")),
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

fn open_ora(hwnd: HWND) -> Option<PathBuf> {
    open_local_file(hwnd, w!("Проект FLS: открыть OpenRaster"), w!("OpenRaster (*.ora)\0*.ora\0"))
}

fn open_note_video(hwnd: HWND) -> Option<PathBuf> {
    open_local_file(hwnd, w!("Выбрать видео для заметки"), w!("Видео (*.mp4; *.webm)\0*.mp4;*.webm\0"))
}

fn open_local_file(hwnd: HWND, title: windows::core::PCWSTR, filter: windows::core::PCWSTR) -> Option<PathBuf> {
    let mut buffer = vec![0u16; 32_768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: hwnd,
        lpstrFilter: filter,
        nFilterIndex: 1,
        lpstrTitle: title,
        lpstrFile: PWSTR(buffer.as_mut_ptr()),
        nMaxFile: buffer.len() as u32,
        Flags: OFN_EXPLORER
            | OFN_NOCHANGEDIR
            | OFN_PATHMUSTEXIST
            | OFN_FILEMUSTEXIST
            | OFN_NODEREFERENCELINKS,
        ..Default::default()
    };
    if !unsafe { GetOpenFileNameW(&mut dialog) }.as_bool() {
        return None;
    }
    let end = buffer.iter().position(|v| *v == 0)?;
    Some(PathBuf::from(OsString::from_wide(&buffer[..end])))
}

fn can_compose() -> bool {
    unsafe {
        let mut contrast = HIGHCONTRASTW {
            cbSize: size_of::<HIGHCONTRASTW>() as u32,
            ..Default::default()
        };
        SystemParametersInfoW(
            SPI_GETHIGHCONTRAST,
            contrast.cbSize,
            Some((&mut contrast as *mut HIGHCONTRASTW).cast()),
            Default::default(),
        )
        .is_ok()
            && !contrast.dwFlags.contains(HCF_HIGHCONTRASTON)
            && GetSystemMetrics(SM_REMOTESESSION) == 0
            && DwmIsCompositionEnabled().is_ok_and(|v| v.as_bool())
    }
}

// DWMWA_SYSTEMBACKDROP_TYPE is documented on Windows 11 build 22621+.
// Use the attribute itself as a capability probe; do not infer support
// from the OS version, a wallpaper colour, or DWM composition alone.
fn set_backdrop(hwnd: HWND, value: DWM_SYSTEMBACKDROP_TYPE) -> WinResult<()> {
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            std::ptr::from_ref(&value).cast(),
            size_of::<DWM_SYSTEMBACKDROP_TYPE>() as u32,
        )
    }
}

fn desktop_acrylic(hwnd: HWND) -> bool {
    let full = MARGINS {
        cxLeftWidth: -1,
        cxRightWidth: -1,
        cyTopHeight: -1,
        cyBottomHeight: -1,
    };
    let mut actual = DWMSBT_NONE;
    // Windows 11 maps TRANSIENTWINDOW to Desktop Acrylic, not wallpaper
    // Mica. Windows can still substitute a solid fill under system policy.
    unsafe {
        set_backdrop(hwnd, DWMSBT_TRANSIENTWINDOW).is_ok()
            && DwmExtendFrameIntoClientArea(hwnd, &full).is_ok()
            && DwmGetWindowAttribute(
                hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                std::ptr::from_mut(&mut actual).cast(),
                size_of::<DWM_SYSTEMBACKDROP_TYPE>() as u32,
            )
            .is_ok()
            && actual == DWMSBT_TRANSIENTWINDOW
    }
}

fn clear_backdrop(hwnd: HWND) -> bool {
    // Always undo both parts, including partially failed installations.
    let none = set_backdrop(hwnd, DWMSBT_NONE);
    let frame = unsafe { DwmExtendFrameIntoClientArea(hwnd, &MARGINS::default()) };
    none.is_ok() && frame.is_ok()
}

fn apply_surface(
    hwnd: HWND,
    controller: &ICoreWebView2Controller,
    old: WindowsSurface,
    next: WindowsSurface,
) -> bool {
    // DWM may honour undefined alpha from GDI child controls even *outside*
    // a blur region. Opt out on the parent while the browser is attached.
    unsafe {
        let composition = |enabled: bool| DWM_BLURBEHIND {
            dwFlags: DWM_BB_ENABLE,
            fEnable: enabled.into(),
            ..Default::default()
        };
        let control = controller.cast::<ICoreWebView2Controller2>();
        if next.glass
            && let Ok(control) = &control
            && GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & WS_EX_LAYERED.0 as isize == 0
        {
            let material = if next.desktop {
                // Don't substitute an unblurred legacy alpha surface if
                // Desktop Acrylic or any part of the readback fails.
                DwmEnableBlurBehindWindow(hwnd, &composition(false)).is_ok()
                    && desktop_acrylic(hwnd)
            } else {
                (!old.desktop || clear_backdrop(hwnd))
                    && DwmEnableBlurBehindWindow(hwnd, &composition(true)).is_ok()
            };
            let mut actual = COREWEBVIEW2_COLOR::default();
            if material
                && control
                    .SetDefaultBackgroundColor(COREWEBVIEW2_COLOR::default())
                    .is_ok()
                && control.DefaultBackgroundColor(&mut actual).is_ok()
                && actual.A == 0
            {
                return true;
            }
        }
        if let Ok(control) = control {
            let _ = control.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                A: 255,
                R: 22,
                G: 24,
                B: 30,
            });
        }
        let _ = DwmEnableBlurBehindWindow(hwnd, &composition(false));
        if old.desktop || next.desktop {
            clear_backdrop(hwnd);
        }
        !next.glass
    }
}

/// Removing WS_EX_LAYERED requires re-establishing the DWM client surface.
fn window_opacity(hwnd: HWND, value: f64) -> bool {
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
            // Stay opaque even if removing the style itself fails.
            let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style & !layer);
            let _ = RedrawWindow(
                Some(hwnd),
                None,
                None,
                RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
            );
            return true;
        }
    }
    false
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
                let mut info = MONITORINFO {
                    cbSize: size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                let (w, h) = if GetMonitorInfoW(monitor, &mut info).as_bool() {
                    let r = info.rcWork;
                    (r.right - r.left, r.bottom - r.top)
                } else {
                    (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN))
                };
                min.ptMinTrackSize.x = fit(900, w, scale);
                min.ptMinTrackSize.y = fit(600, h, scale);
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
                browser_win::FOCUS_BOARD if browser_win::can_focus_board(wp) => {
                    let _ = host
                        .control
                        .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                    return LRESULT(0);
                }
                WM_ACTIVATE => {
                    if host.desktop_requested.get() && wp.0 & 0xffff != WA_INACTIVE as usize {
                        host.refresh_surface();
                    }
                    let name = if wp.0 & 0xffff == WA_INACTIVE as usize {
                        "blur"
                    } else {
                        "focus"
                    };
                    let _ = script(&host.view, &event(name));
                }
                WM_DWMCOMPOSITIONCHANGED
                | WM_SETTINGCHANGE
                | WM_THEMECHANGED
                | WM_DISPLAYCHANGE => host.refresh_surface(),
                WM_FONTCHANGE => {
                    let _ = script(&host.view, &event("fontsChanged"));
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
        let width = fit(1440, work.right - work.left, dpi);
        let height = fit(920, work.bottom - work.top, dpi);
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
        glass_requested: Cell::new(false),
        desktop_requested: Cell::new(false),
        browser_opening: Cell::new(false),
        surface_syncing: Cell::new(false),
        opacity_requested: Cell::new(1.0),
        surface: Cell::new(WindowsSurface::OPAQUE),
        dialog: Cell::new(false),
        alive: Cell::new(true),
        clipboard: RefCell::new(win_clipboard::Reader::default()),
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
