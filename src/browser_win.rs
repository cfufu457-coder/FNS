//! WebView2 web pane in the FNS window. Only Win32 layout/focus is shared
//! with the board. The web controller has its own verified InPrivate profile,
//! no FNS messages, injected scripts, host objects or local file access.
#[path = "browser_chrome.rs"]
mod chrome;
#[path = "browser_pane.rs"]
mod pane;
use pane::{LaunchGate, Palette, Pane, Phase, Slot, Toolbar, Zone, next_zone, px};
#[path = "browser_url.rs"]
mod url_policy;

use crate::desktop_window::{BrowserCommand, BrowserKey, browser_command};
use crate::loader;
use std::{
    cell::{Cell, OnceCell, RefCell},
    env, fs,
    path::PathBuf,
    rc::Rc,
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
        Foundation::{
            E_ACCESSDENIED, E_POINTER, ERROR_CLASS_ALREADY_EXISTS, GetLastError, HINSTANCE, HWND,
            LPARAM, LRESULT, RECT, WPARAM,
        },
        Graphics::Gdi::{HDC, InvalidateRect},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
            Controls::{DRAWITEMSTRUCT, EM_LIMITTEXT, EM_SETCUEBANNER, EM_SETSEL},
            HiDpi::GetDpiForWindow,
            Input::KeyboardAndMouse::{
                EnableWindow, GetFocus, GetKeyState, SetFocus, VK_CONTROL, VK_ESCAPE, VK_F5, VK_F6,
                VK_LEFT, VK_MENU, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_TAB,
            },
            WindowsAndMessaging::*,
        },
    },
    core::{BOOL, Error, HSTRING, Interface, PCWSTR, PWSTR, Result as WinResult, w},
};

const BROWSER_CLASS: PCWSTR = w!("FNS.BrowserPane");
const TITLE: PCWSTR = w!("FNS · Браузер");
const NOTICE: PCWSTR = w!("Приватная вкладка   ·   Фото: правая кнопка → копировать изображение");
const STARTING: PCWSTR = w!("Запуск приватного режима…");
const BACK: u16 = 2001;
const FORWARD: u16 = 2002;
const RELOAD: u16 = 2003;
const ADDRESS: u16 = 2004;
const GO: u16 = 2005;
const STATUS: u16 = 2006;
const ADDR_FOCUS: u16 = 2007;
const SPLIT: u16 = 2008;
const CLOSE: u16 = 2009;
const PAGE_FOCUS: u16 = 2010;
const BOARD_FOCUS: u16 = 2011;
const SHORTCUT: u32 = WM_APP + 20;
const RENDERER_FAILED: u32 = WM_APP + 21;
const ENGINE_READY: u32 = WM_APP + 22;
pub const DISMISS: u32 = WM_APP + 23;
pub const RELAYOUT: u32 = WM_APP + 24;
pub const FOCUS_BOARD: u32 = WM_APP + 25;

thread_local! {
    static BROWSER: RefCell<Option<Rc<Browser>>> = const { RefCell::new(None) };
}

struct TempProfile(PathBuf);
impl TempProfile {
    fn new() -> Result<Self, String> {
        // WebView2 environment variables may otherwise substitute its data
        // directory or runtime, defeating isolation. No inherited overrides
        // are honored by this embedded pane.
        if env::vars_os().any(|(name, _)| {
            name.to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("WEBVIEW2_")
        }) {
            return Err(
                "Для браузера FNS убери переопределения WEBVIEW2_ и попробуй снова.".into(),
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
        // Chromium may release files after Close. Never hold the board UI for
        // a retry or reuse a previous session if cleanup is interrupted.
        let path = self.0.clone();
        let _ = std::thread::Builder::new()
            .name("fns-web-cleanup".into())
            .spawn(move || {
                for _ in 0..24 {
                    match fs::remove_dir_all(&path) {
                        Ok(()) => break,
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
                        Err(_) => std::thread::sleep(Duration::from_millis(100)),
                    }
                }
            });
    }
}

struct Parts {
    back: HWND,
    forward: HWND,
    reload: HWND,
    address: HWND,
    go: HWND,
    split: HWND,
    close: HWND,
    status: HWND,
}

struct Engine {
    controller: ICoreWebView2Controller,
    view: ICoreWebView2,
}

struct Browser {
    hwnd: HWND,
    parent: HWND,
    parts: Parts,
    engine: OnceCell<Engine>,
    profile: Rc<TempProfile>,
    fonts: RefCell<chrome::Fonts>,
    alive: Cell<bool>,
    gate: RefCell<LaunchGate>,
    palette: Cell<Palette>,
    has_page: Cell<bool>,
    page_visible: Cell<bool>,
    shown: Cell<bool>,
    split_preference: Cell<Option<bool>>,
    split: Cell<bool>,
    can_split: Cell<bool>,
}

fn current() -> Option<Rc<Browser>> {
    // Drop the RefCell borrow before every Win32 or COM call: these calls can
    // synchronously re-enter the host's window procedure.
    BROWSER
        .with(|state| state.borrow().clone())
        .filter(|b| b.alive.get())
}

/// Includes the native landing page, failed renderer and minimized panes.
pub fn is_open() -> bool {
    current().is_some()
}

fn focus_is_in_pane(hwnd: HWND) -> bool {
    unsafe {
        let focused = GetFocus();
        focused == hwnd || IsChild(hwnd, focused).as_bool()
    }
}

fn ctrl() -> bool {
    unsafe { GetKeyState(i32::from(VK_CONTROL.0)) < 0 }
}
fn alt() -> bool {
    unsafe { GetKeyState(i32::from(VK_MENU.0)) < 0 }
}
fn shift() -> bool {
    unsafe { GetKeyState(i32::from(VK_SHIFT.0)) < 0 }
}

fn shortcut(key: u32) -> Option<BrowserCommand> {
    let key = if key == u32::from(VK_F5.0) {
        BrowserKey::F5
    } else if key == u32::from(VK_F6.0) {
        BrowserKey::F6
    } else if key == u32::from(VK_LEFT.0) {
        BrowserKey::Left
    } else if key == u32::from(VK_RIGHT.0) {
        BrowserKey::Right
    } else {
        BrowserKey::Letter(char::from_u32(key)?)
    };
    browser_command(key, ctrl(), alt(), shift())
}

fn accelerator(
    args: &ICoreWebView2AcceleratorKeyPressedEventArgs,
    origin: Zone,
    browser: &Browser,
) -> WinResult<()> {
    unsafe {
        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
        let mut key = 0;
        args.VirtualKey(&mut key)?;
        args.KeyEventKind(&mut kind)?;
        if !matches!(
            kind,
            COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN | COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
        ) {
            return Ok(());
        }
        let Some(command) = shortcut(key) else {
            return Ok(());
        };
        // A board editor owns all of its shortcuts; only the explicit F6
        // focus cycle can leave it, and only while a split pane is present.
        if origin == Zone::Board
            && (!browser.split.get() || !matches!(command, BrowserCommand::Cycle { .. }))
        {
            return Ok(());
        }
        args.SetHandled(true)?;
        let mut physical = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        args.PhysicalKeyStatus(&mut physical)?;
        if !physical.WasKeyDown.as_bool() {
            // Never call back into a WebView from its synchronous accelerator.
            let id = browser.command_id(command, origin);
            PostMessageW(
                Some(browser.hwnd),
                SHORTCUT,
                WPARAM(usize::from(id)),
                LPARAM(0),
            )?;
        }
        Ok(())
    }
}

pub fn install_board_cycle(control: &ICoreWebView2Controller, token: &mut i64) -> WinResult<()> {
    unsafe {
        control.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args
                    && let Some(browser) = current().filter(|b| b.shown.get())
                {
                    accelerator(&args, Zone::Board, &browser)?;
                }
                Ok(())
            })),
            token,
        )
    }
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
    // The FNS message loop is already running. Never start a nested pump or
    // block it while Edge starts: closing, autosave and the board remain live.
    fn initialize(self: &Rc<Self>) -> Result<(), String> {
        let expected = self.profile.0.join("WebView2");
        fs::create_dir(&expected)
            .map_err(|e| format!("Не удалось создать приватный профиль: {e}"))?;
        let loader_dir = env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .ok_or("Не удалось определить локальную папку Windows для WebView2.")?
            .join("FNS-WebView2-Helper");
        let weak = Rc::downgrade(self);
        let profile = Rc::clone(&self.profile);
        let handler =
            CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |result, env| {
                let _guard = profile; // Keep ephemeral data alive until creation finishes.
                if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
                    let setup = result
                        .and_then(|_| env.ok_or_else(|| Error::from_hresult(E_POINTER)))
                        .and_then(|env| browser.create_controller(env));
                    if setup.is_err() {
                        browser.fail_later();
                    }
                }
                Ok(())
            }));
        loader::create_environment_with_loader(&expected, &loader_dir, &handler)
            .map_err(|e| e.to_string())
    }

    fn create_controller(self: &Rc<Self>, environment: ICoreWebView2Environment) -> WinResult<()> {
        unsafe {
            // Verify the effective path: an administrative policy can
            // silently override the separate folder supplied to WebView2.
            let mut path = PWSTR::null();
            environment
                .cast::<ICoreWebView2Environment7>()?
                .UserDataFolder(&mut path)?;
            let found = PathBuf::from(take_pwstr(path));
            let expected = self.profile.0.join("WebView2");
            if !matches!((expected.canonicalize(),found.canonicalize()),(Ok(a),Ok(b)) if a==b) {
                return Err(Error::from_hresult(E_ACCESSDENIED));
            }
            let features = environment.cast::<ICoreWebView2Environment10>()?;
            let options = features.CreateCoreWebView2ControllerOptions()?;
            options.SetProfileName(w!("FNSIndependentSession"))?;
            options.SetIsInPrivateModeEnabled(true)?;
            let weak = Rc::downgrade(self);
            let profile = Rc::clone(&self.profile);
            let done = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
                move |result, controller| {
                    let _guard = profile;
                    let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) else {
                        if let Some(c) = controller {
                            let _ = c.Close();
                        }
                        return Ok(());
                    };
                    let setup = result
                        .and_then(|_| controller.ok_or_else(|| Error::from_hresult(E_POINTER)))
                        .and_then(|controller| {
                            controller.SetIsVisible(false)?;
                            let view = controller.CoreWebView2()?;
                            let engine = Engine { controller, view };
                            browser
                                .engine
                                .set(engine)
                                .map_err(|_| Error::from_hresult(E_ACCESSDENIED))?;
                            let engine = browser
                                .engine
                                .get()
                                .ok_or_else(|| Error::from_hresult(E_POINTER))?;
                            browser.configure(&environment, engine)
                        });
                    if setup.is_err() {
                        browser.fail_later();
                    }
                    Ok(())
                },
            ));
            features.CreateCoreWebView2ControllerWithOptions(self.hwnd, &options, &done)
        }
    }

    fn fail_later(&self) {
        unsafe {
            let _ = PostMessageW(Some(self.hwnd), RENDERER_FAILED, WPARAM(0), LPARAM(0));
        }
    }

    fn configure(
        self: &Rc<Self>,
        environment: &ICoreWebView2Environment,
        engine: &Engine,
    ) -> WinResult<()> {
        // All hooks are installed before any user navigation. Fail closed if
        // the installed runtime lacks a needed policy interface.
        unsafe {
            // This controller displays websites, not the workspace. An
            // unstyled page expects white behind transparent content.
            engine
                .controller
                .cast::<ICoreWebView2Controller2>()?
                .SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                    A: 255,
                    R: 255,
                    G: 255,
                    B: 255,
                })?;
            let settings = engine.view.Settings()?;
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
            engine
                .controller
                .cast::<ICoreWebView2Controller4>()?
                .SetAllowExternalDrop(false)?;

            let mut actual_in_private = BOOL(0);
            engine
                .view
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
            install_copy_image(&engine.view, &mut token)?;
            // The context event is only emitted when native menus are enabled.
            // Enable it only after the filtering handler was installed.
            settings.SetAreDefaultContextMenusEnabled(true)?;
            engine
                .view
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
            let filtered = engine.view.cast::<ICoreWebView2_22>()?;
            filtered.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
            let environment = environment.clone();
            engine.view.add_WebResourceRequested(
                &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut raw = PWSTR::null();
                    let allowed = args
                        .Request()
                        .and_then(|request| request.Uri(&mut raw))
                        .is_ok()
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
                        if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
                            browser.status(w!(
                                "Этот тип адреса не разрешён. Используй HTTP или HTTPS."
                            ));
                        }
                    }
                }
                Ok(())
            }));
            engine.view.add_NavigationStarting(&block, &mut token)?;
            engine
                .view
                .add_FrameNavigationStarting(&block, &mut token)?;
            engine.view.add_NewWindowRequested(
                &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetHandled(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            engine.view.add_PermissionRequested(
                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            engine
                .view
                .cast::<ICoreWebView2_4>()?
                .add_DownloadStarting(
                    &DownloadStartingEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                            args.SetHandled(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            engine
                .view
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
            engine
                .view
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
            engine
                .view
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
            engine.view.add_SourceChanged(
                &SourceChangedEventHandler::create(Box::new(move |_, _| {
                    if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
                        browser.location();
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            engine.view.add_HistoryChanged(
                &HistoryChangedEventHandler::create(Box::new(move |_, _| {
                    if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
                        browser.history();
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let weak = Rc::downgrade(self);
            engine.view.add_NavigationCompleted(
                &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                    if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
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
            engine.view.add_ProcessFailed(
                &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                    if let (Some(browser), Some(args)) =
                        (weak.upgrade().filter(|p| p.alive.get()), args)
                    {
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

            let weak = Rc::downgrade(self);
            engine.controller.add_AcceleratorKeyPressed(
                &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args
                        && let Some(browser) =
                            weak.upgrade().filter(|p| p.alive.get() && p.shown.get())
                    {
                        accelerator(&args, Zone::Page, &browser)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;

            // The one fixed engine command prevents page-controlled file
            // choosers. Never accept CDP commands or paths from either view.
            // No page may load until this asynchronous guard succeeds.
            let weak = Rc::downgrade(self);
            let done =
                CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, _| {
                    if let Some(browser) = weak.upgrade().filter(|p| p.alive.get()) {
                        let msg = if result.is_ok() {
                            ENGINE_READY
                        } else {
                            RENDERER_FAILED
                        };
                        PostMessageW(Some(browser.hwnd), msg, WPARAM(0), LPARAM(0))?;
                    }
                    Ok(())
                }));
            engine.view.CallDevToolsProtocolMethod(
                w!("Page.setInterceptFileChooserDialog"),
                w!(r#"{"enabled":true,"mode":"cancel"}"#),
                &done,
            )
        }
    }

    fn phase(&self) -> Phase {
        self.gate.borrow().phase()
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

    fn repaint(&self) {
        unsafe {
            let _ = InvalidateRect(Some(self.hwnd), None, false);
        }
    }

    fn location(&self) {
        let Some(engine) = self.engine.get() else {
            return;
        };
        unsafe {
            if GetFocus() == self.parts.address {
                return;
            }
            let mut raw = PWSTR::null();
            if engine.view.Source(&mut raw).is_ok() {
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
            let ready = self.phase() == Phase::Ready && self.has_page.get();
            if ready && let Some(engine) = self.engine.get() {
                let _ = engine.view.CanGoBack(&mut back);
                let _ = engine.view.CanGoForward(&mut forward);
            }
            let _ = EnableWindow(self.parts.back, back.as_bool());
            let _ = EnableWindow(self.parts.forward, forward.as_bool());
            let _ = EnableWindow(self.parts.reload, ready);
        }
    }

    fn toolbar(&self) -> WinResult<(Toolbar, RECT, i32)> {
        unsafe {
            let mut bounds = RECT::default();
            GetClientRect(self.hwnd, &mut bounds)?;
            let dpi = GetDpiForWindow(self.hwnd).max(96) as i32;
            Ok((
                Toolbar::new(bounds.right, dpi, self.can_split.get()),
                bounds,
                dpi,
            ))
        }
    }

    fn layout(&self) -> WinResult<()> {
        unsafe {
            if !self.shown.get() {
                self.page_visible.set(false);
                if let Some(engine) = self.engine.get() {
                    let _ = engine.controller.SetIsVisible(false);
                }
                return Ok(());
            }
            let (bar, mut bounds, dpi) = self.toolbar()?;
            let p = &self.parts;
            if self.fonts.borrow().dpi != dpi {
                let fonts = chrome::Fonts::new(
                    dpi,
                    &[
                        p.back, p.forward, p.reload, p.address, p.go, p.split, p.close,
                    ],
                    p.status,
                );
                self.fonts.replace(fonts);
            }
            let field = bar.address;
            let edit = Slot {
                x: field.x + px(9, dpi),
                y: field.y + px(7, dpi),
                w: (field.w - px(18, dpi)).max(1),
                h: px(21, dpi),
            };
            for (child, slot) in [
                (p.back, bar.back),
                (p.forward, bar.forward),
                (p.reload, bar.reload),
                (p.address, edit),
                (p.go, bar.go),
                (p.close, bar.close),
                (p.status, bar.status),
            ] {
                MoveWindow(child, slot.x, slot.y, slot.w, slot.h, true)?;
            }
            if let Some(slot) = bar.split {
                MoveWindow(p.split, slot.x, slot.y, slot.w, slot.h, true)?;
                self.set_text(
                    p.split,
                    if self.split.get() {
                        w!("Развернуть браузер")
                    } else {
                        w!("Рядом с доской")
                    },
                );
                let _ = ShowWindow(p.split, SW_SHOWNA);
                let _ = InvalidateRect(Some(p.split), None, false);
            } else {
                let _ = ShowWindow(p.split, SW_HIDE);
            }
            self.repaint();
            if let Some(engine) = self.engine.get() {
                // A failed web renderer must never prevent returning to the board.
                if self.phase() == Phase::Ready && self.has_page.get() && bar.bottom < bounds.bottom
                {
                    bounds.top = bar.bottom;
                    bounds.left = 1;
                    engine.controller.SetBounds(bounds)?;
                    engine.controller.SetIsVisible(true)?;
                    self.page_visible.set(true);
                } else {
                    self.page_visible.set(false);
                    let _ = engine.controller.SetIsVisible(false);
                }
            }
            Ok(())
        }
    }

    fn ready(&self) {
        if self.phase() != Phase::Starting || self.engine.get().is_none() {
            return;
        }
        let pending = self.gate.borrow_mut().ready();
        self.status(NOTICE);
        self.history();
        self.repaint();
        if let Some(address) = pending {
            self.navigate(&address);
        }
    }

    fn fail(&self) {
        if self.phase() == Phase::Failed {
            return;
        }
        self.gate.borrow_mut().fail();
        self.has_page.set(false);
        self.page_visible.set(false);
        self.status(w!(
            "Вкладка остановлена. Вернись в FNS и открой браузер заново."
        ));
        self.history();
        unsafe {
            let _ = EnableWindow(self.parts.go, false);
            let _ = EnableWindow(self.parts.address, false);
            if let Some(engine) = self.engine.get() {
                let _ = engine.controller.SetIsVisible(false);
            }
            if self.shown.get() && (!self.split.get() || focus_is_in_pane(self.hwnd)) {
                let _ = SetFocus(Some(self.parts.close));
            }
        }
        self.repaint();
    }

    fn submit(&self) {
        let mut buffer = vec![0u16; 8194];
        let count = unsafe { GetWindowTextW(self.parts.address, &mut buffer) }.max(0) as usize;
        let typed = String::from_utf16_lossy(&buffer[..count]);
        let Some(address) = url_policy::address(&typed) else {
            self.gate.borrow_mut().cancel();
            self.status(w!("Введи публичный адрес HTTP/HTTPS или поисковый запрос."));
            return;
        };
        let accepted = self.gate.borrow_mut().submit(address);
        if let Some(address) = accepted {
            self.navigate(&address);
        } else if self.phase() == Phase::Starting {
            self.status(w!("Откроем после запуска приватной вкладки…"));
        }
    }

    fn navigate(&self, address: &str) {
        let Some(engine) = self.engine.get() else {
            return;
        };
        if self.phase() != Phase::Ready || !url_policy::allowed(address) {
            return;
        }
        let address = HSTRING::from(address);
        self.status(w!("Открываю страницу…"));
        unsafe {
            if engine.view.Navigate(PCWSTR(address.as_ptr())).is_err() {
                self.status(w!("Не удалось открыть этот адрес."));
            } else {
                self.has_page.set(true);
                if self.layout().is_err() {
                    self.fail_later();
                    return;
                }
                self.history();
                if self.page_visible.get() && focus_is_in_pane(self.hwnd) {
                    let _ = engine
                        .controller
                        .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                }
            }
        }
    }

    fn post_host(&self, msg: u32) {
        unsafe {
            let _ = PostMessageW(
                Some(self.parent),
                msg,
                WPARAM(self.hwnd.0 as usize),
                LPARAM(0),
            );
        }
    }

    fn command_id(&self, command: BrowserCommand, from: Zone) -> u16 {
        match command {
            BrowserCommand::Address => ADDR_FOCUS,
            BrowserCommand::Back => BACK,
            BrowserCommand::Forward => FORWARD,
            BrowserCommand::Reload => RELOAD,
            BrowserCommand::Close => CLOSE,
            BrowserCommand::Cycle { reverse } => {
                match next_zone(from, self.split.get(), self.page_visible.get(), reverse) {
                    Zone::Board => BOARD_FOCUS,
                    Zone::Toolbar => ADDR_FOCUS,
                    Zone::Page => PAGE_FOCUS,
                }
            }
        }
    }

    fn choose(&self, id: u16) {
        if !self.alive.get() {
            return;
        }
        unsafe {
            match id {
                CLOSE => self.post_host(DISMISS),
                SPLIT if self.can_split.get() => {
                    self.split_preference.set(Some(!self.split.get()));
                    self.post_host(RELAYOUT);
                }
                GO => self.submit(),
                BOARD_FOCUS if self.shown.get() && self.split.get() => self.post_host(FOCUS_BOARD),
                PAGE_FOCUS if self.page_visible.get() => {
                    if let Some(engine) = self.engine.get() {
                        let _ = engine
                            .controller
                            .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                    }
                }
                ADDR_FOCUS if self.phase() == Phase::Failed => {
                    let _ = SetFocus(Some(self.parts.close));
                }
                ADDR_FOCUS => {
                    let _ = SetFocus(Some(self.parts.address));
                    SendMessageW(
                        self.parts.address,
                        EM_SETSEL,
                        Some(WPARAM(0)),
                        Some(LPARAM(-1)),
                    );
                }
                _ if self.phase() == Phase::Ready && self.has_page.get() => {
                    if let Some(engine) = self.engine.get() {
                        match id {
                            BACK => {
                                let _ = engine.view.GoBack();
                            }
                            FORWARD => {
                                let _ = engine.view.GoForward();
                            }
                            RELOAD => {
                                let _ = engine.view.Reload();
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
    }

    fn close(&self) {
        if self.alive.replace(false) {
            unsafe {
                if let Some(engine) = self.engine.get() {
                    let _ = engine.controller.Close();
                }
                let _ = DestroyWindow(self.hwnd);
            }
        }
    }
}

extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        let Some(browser) = current().filter(|b| b.hwnd == hwnd) else {
            return DefWindowProcW(hwnd, msg, wp, lp);
        };
        match msg {
            WM_CLOSE => browser.choose(CLOSE),
            ENGINE_READY => browser.ready(),
            RENDERER_FAILED => browser.fail(),
            WM_DPICHANGED_AFTERPARENT => browser.post_host(RELAYOUT),
            SHORTCUT => browser.choose(wp.0 as u16),
            WM_COMMAND => {
                let id = wp.0 as u16;
                if id == ADDRESS {
                    match wp.0 >> 16 {
                        code if code == EN_CHANGE as usize
                            && browser.phase() == Phase::Starting =>
                        {
                            browser.gate.borrow_mut().cancel();
                            browser.status(STARTING);
                        }
                        code if code == EN_SETFOCUS as usize || code == EN_KILLFOCUS as usize => {
                            browser.repaint()
                        }
                        _ => {}
                    }
                } else if (wp.0 >> 16) == BN_CLICKED as usize {
                    browser.choose(id);
                }
            }
            WM_ERASEBKGND => return LRESULT(1),
            WM_CTLCOLOREDIT | WM_CTLCOLORSTATIC => {
                let brush = chrome::control_color(
                    HDC(wp.0 as *mut _),
                    msg == WM_CTLCOLOREDIT,
                    browser.palette.get(),
                );
                return LRESULT(brush.0 as isize);
            }
            WM_DRAWITEM if lp.0 != 0 => {
                let item = &*(lp.0 as *const DRAWITEMSTRUCT);
                chrome::draw_button(
                    item,
                    &browser.fonts.borrow(),
                    browser.split.get(),
                    browser.palette.get(),
                );
                return LRESULT(1);
            }
            WM_PAINT => {
                if let Ok((bar, _, _)) = browser.toolbar() {
                    chrome::paint(
                        hwnd,
                        &browser.fonts.borrow(),
                        bar,
                        browser.phase(),
                        !browser.has_page.get(),
                        GetFocus() == browser.parts.address,
                        browser.palette.get(),
                    );
                } else {
                    return DefWindowProcW(hwnd, msg, wp, lp);
                }
            }
            _ => return DefWindowProcW(hwnd, msg, wp, lp),
        }
        LRESULT(0)
    }
}

fn create_window(parent: HWND) -> WinResult<(HWND, Parts)> {
    unsafe {
        let instance = HINSTANCE(GetModuleHandleW(None)?.0);
        let class = WNDCLASSW {
            hInstance: instance,
            lpfnWndProc: Some(wnd_proc),
            lpszClassName: BROWSER_CLASS,
            hCursor: LoadCursorW(None, IDC_ARROW)?,
            ..Default::default()
        };
        if RegisterClassW(&class) == 0 && GetLastError() != ERROR_CLASS_ALREADY_EXISTS {
            return Err(Error::from_thread());
        }
        let hwnd = CreateWindowExW(
            WS_EX_CONTROLPARENT,
            BROWSER_CLASS,
            TITLE,
            WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            0,
            0,
            1,
            1,
            Some(parent),
            None,
            Some(instance),
            None,
        )?;
        let child = |id: u16, kind: PCWSTR, text: PCWSTR, style: WINDOW_STYLE| -> WinResult<HWND> {
            CreateWindowExW(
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
            )
        };
        let button = |id, text| {
            child(
                id,
                w!("BUTTON"),
                text,
                WS_TABSTOP | WINDOW_STYLE(BS_OWNERDRAW as u32),
            )
        };
        let build = || -> WinResult<Parts> {
            Ok(Parts {
                back: button(BACK, w!("Назад"))?,
                forward: button(FORWARD, w!("Вперёд"))?,
                reload: button(RELOAD, w!("Обновить"))?,
                address: child(
                    ADDRESS,
                    w!("EDIT"),
                    PCWSTR::null(),
                    WS_TABSTOP | WINDOW_STYLE(ES_AUTOHSCROLL as u32),
                )?,
                go: button(GO, w!("Открыть или найти"))?,
                split: button(SPLIT, w!("Рядом с доской"))?,
                close: button(CLOSE, w!("Вернуться в FNS (Ctrl + W)"))?,
                // SS_ENDELLIPSIS | SS_NOPREFIX: a long hint cannot wrap under the page.
                status: child(
                    STATUS,
                    w!("STATIC"),
                    STARTING,
                    WINDOW_STYLE(0x4000 | 0x0080),
                )?,
            })
        };
        let parts = build().inspect_err(|_| {
            let _ = DestroyWindow(hwnd);
        })?;
        SendMessageW(parts.address, EM_LIMITTEXT, Some(WPARAM(8192)), None);
        SendMessageW(
            parts.address,
            EM_SETCUEBANNER,
            Some(WPARAM(1)),
            Some(LPARAM(w!("Адрес или поиск в DuckDuckGo").as_ptr() as isize)),
        );
        Ok((hwnd, parts))
    }
}

/// Called from a posted workspace action, not its WebMessageReceived callback.
pub fn open(parent: HWND) -> Result<(), String> {
    if let Some(browser) = current() {
        if browser.phase() != Phase::Failed {
            browser.choose(ADDR_FOCUS);
            return Ok(());
        }
        shutdown();
    }
    let browser = attach(parent)?;
    browser.initialize().inspect_err(|_| shutdown())
}

fn attach(parent: HWND) -> Result<Rc<Browser>, String> {
    let profile = Rc::new(TempProfile::new()?);
    let (hwnd, parts) =
        create_window(parent).map_err(|e| format!("Не удалось создать вкладку: {e}"))?;
    let browser = Rc::new(Browser {
        hwnd,
        parent,
        parts,
        profile,
        engine: OnceCell::new(),
        fonts: RefCell::new(chrome::Fonts::default()),
        alive: Cell::new(true),
        gate: RefCell::new(LaunchGate::default()),
        palette: Cell::new(Palette::default()),
        has_page: Cell::new(false),
        page_visible: Cell::new(false),
        shown: Cell::new(false),
        split_preference: Cell::new(None),
        split: Cell::new(false),
        can_split: Cell::new(false),
    });
    BROWSER.with(|state| state.replace(Some(Rc::clone(&browser))));
    browser.history();
    Ok(browser)
}

/// Only the trusted workspace can supply theme colours. The weak reference
/// prevents a late completion from repainting a newly opened session.
pub fn palette_sink() -> impl FnOnce([String; 3]) {
    let owner = current().map(|b| Rc::downgrade(&b)).unwrap_or_default();
    move |value| {
        let Some(browser) = owner.upgrade().filter(|b| b.alive.get()) else {
            return;
        };
        let Some(palette) = Palette::parse([&value[0], &value[1], &value[2]]) else {
            return;
        };
        browser.palette.set(palette);
        browser.repaint();
        let p = &browser.parts;
        for control in [
            p.back, p.forward, p.reload, p.address, p.go, p.split, p.close, p.status,
        ] {
            unsafe {
                let _ = InvalidateRect(Some(control), None, true);
            }
        }
    }
}

pub fn matches_pane(handle: WPARAM) -> bool {
    current().is_some_and(|b| b.hwnd.0 as usize == handle.0)
}

pub fn can_focus_board(handle: WPARAM) -> bool {
    current().is_some_and(|b| b.hwnd.0 as usize == handle.0 && b.shown.get() && b.split.get())
}

pub fn shutdown() {
    let browser = BROWSER.with(|state| state.take());
    if let Some(browser) = browser {
        browser.close();
    }
}

/// Reserve a disjoint right-hand pane on wide windows; compact windows
/// switch to one full-width tab. The board keeps its renderer and undo state.
pub fn resize(rect: &mut RECT, visible: bool) -> WinResult<bool> {
    let Some(browser) = current() else {
        return Ok(visible);
    };
    unsafe {
        let show = visible && rect.right > 0 && rect.bottom > 0;
        browser.shown.set(show);
        if !show {
            let _ = ShowWindow(browser.hwnd, SW_HIDE);
            browser.layout()?;
            return Ok(false);
        }
        let dpi = GetDpiForWindow(browser.parent).max(96) as i32;
        let pane = Pane::new(rect.right, dpi, browser.split_preference.get());
        browser.can_split.set(pane.can_split);
        let was_split = browser.split.replace(pane.board_width > 0);
        let focus = GetFocus();
        let had_page = browser.page_visible.get();
        let hidden_focus = pane.hides_focus(
            was_split,
            IsChild(browser.parent, focus).as_bool() && !IsChild(browser.hwnd, focus).as_bool(),
            focus == browser.parts.split,
        );
        SetWindowPos(
            browser.hwnd,
            Some(HWND_TOP),
            pane.board_width,
            0,
            rect.right - pane.board_width,
            rect.bottom,
            SWP_SHOWWINDOW | SWP_NOACTIVATE,
        )?;
        browser.layout()?;
        let page_hidden = had_page
            && !browser.page_visible.get()
            && IsChild(browser.hwnd, focus).as_bool()
            && focus != browser.parts.address;
        if (hidden_focus || page_hidden) && !focus.is_invalid() {
            // Never keep typing in a hidden note, or redirect those keys into
            // a website merely because a window changed size.
            browser.choose(ADDR_FOCUS);
        }
        rect.right = pane.board_width;
        Ok(rect.right > 0)
    }
}

pub fn notify_move() {
    if let Some(browser) = current()
        && let Some(engine) = browser.engine.get()
    {
        unsafe {
            let _ = engine.controller.NotifyParentWindowPositionChanged();
        }
    }
}

pub fn focus_address() {
    if let Some(browser) = current().filter(|b| b.shown.get()) {
        browser.choose(ADDR_FOCUS);
    }
}

pub fn focus_if_full() -> bool {
    let Some(browser) = current().filter(|b| b.shown.get() && !b.split.get()) else {
        return false;
    };
    unsafe {
        if browser.phase() == Phase::Failed {
            let _ = SetFocus(Some(browser.parts.close));
        } else if browser.page_visible.get()
            && let Some(engine) = browser.engine.get()
        {
            let _ = engine
                .controller
                .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        } else {
            let _ = SetFocus(Some(browser.parts.address));
        }
    }
    true
}

/// Never intercept shortcuts intended for the board or route board keys to
/// a website. Web content uses AcceleratorKeyPressed; native controls use this.
pub fn translate(msg: &MSG) -> bool {
    if !matches!(msg.message, WM_KEYDOWN | WM_SYSKEYDOWN) {
        return false;
    }
    let Some(browser) = current().filter(|b| b.shown.get()) else {
        return false;
    };
    let p = &browser.parts;
    if ![
        p.address, p.back, p.forward, p.reload, p.go, p.split, p.close,
    ]
    .contains(&msg.hwnd)
    {
        return false;
    }
    let repeated = msg.lParam.0 & (1 << 30) != 0;
    if msg.hwnd == p.address && msg.wParam.0 == usize::from(b'A') && ctrl() && !alt() && !shift() {
        browser.choose(ADDR_FOCUS);
        return true;
    }
    if msg.wParam.0 == usize::from(VK_RETURN.0) && !alt() && !ctrl() {
        if repeated {
            return true;
        }
        if msg.hwnd == p.address {
            browser.choose(GO);
        } else {
            unsafe {
                SendMessageW(msg.hwnd, BM_CLICK, None, None);
            }
        }
        return true;
    }
    if msg.hwnd == p.address && msg.wParam.0 == usize::from(VK_ESCAPE.0) {
        browser.gate.borrow_mut().cancel();
        if browser.page_visible.get()
            && let Some(engine) = browser.engine.get()
        {
            unsafe {
                let _ = engine
                    .controller
                    .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
            browser.location();
        } else {
            browser.set_text(p.address, w!(""));
        }
        if browser.phase() == Phase::Ready {
            browser.status(NOTICE);
        }
        return true;
    }
    if let Some(command) = shortcut(msg.wParam.0 as u32) {
        if !repeated {
            browser.choose(browser.command_id(command, Zone::Toolbar));
        }
        return true;
    }
    msg.wParam.0 == usize::from(VK_TAB.0)
        && unsafe { IsDialogMessageW(browser.hwnd, msg).as_bool() }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// No network or WebView runtime needed. This runs the actual Win32
    /// pane, keyboard, layout and lifecycle path when tested on Windows.
    #[test]
    fn closing_a_child_does_not_close_the_board_and_the_pane_can_reopen() {
        unsafe {
            let parent = CreateWindowExW(
                Default::default(),
                w!("STATIC"),
                w!("test board"),
                WS_CLIPCHILDREN,
                0,
                0,
                1400,
                800,
                None,
                None,
                Some(HINSTANCE(GetModuleHandleW(None).unwrap().0)),
                None,
            )
            .unwrap();
            for _ in 0..2 {
                assert!(!is_open());
                let b = attach(parent).unwrap();
                assert!(is_open());
                assert_eq!(GetParent(b.hwnd).unwrap(), parent);
                assert!(IsChild(parent, b.hwnd).as_bool());
                assert!(IsChild(b.hwnd, b.parts.address).as_bool());
                let dpi = GetDpiForWindow(parent).max(96) as i32;
                let mut client = RECT {
                    left: 0,
                    top: 0,
                    right: px(1400, dpi),
                    bottom: px(780, dpi),
                };
                assert!(resize(&mut client, true).unwrap());
                let mut pane = RECT::default();
                GetClientRect(b.hwnd, &mut pane).unwrap();
                assert_eq!(client.right + pane.right, px(1400, dpi));
                assert_eq!(
                    b.command_id(BrowserCommand::Cycle { reverse: false }, Zone::Toolbar),
                    BOARD_FOCUS
                );
                let tag = WPARAM(b.hwnd.0 as usize);
                assert!(can_focus_board(tag));
                let mut narrow = RECT {
                    right: px(800, dpi),
                    ..client
                };
                assert!(!resize(&mut narrow, true).unwrap());
                assert!(is_open());
                assert!(!can_focus_board(tag));
                assert_eq!(
                    b.command_id(BrowserCommand::Cycle { reverse: true }, Zone::Toolbar),
                    ADDR_FOCUS
                );
                let mut msg = MSG {
                    message: WM_KEYDOWN,
                    hwnd: parent,
                    wParam: WPARAM(VK_RETURN.0 as usize),
                    ..Default::default()
                };
                assert!(!translate(&msg)); // A board key is never sent to the browser.
                msg.hwnd = b.parts.address;
                b.set_text(b.parts.address, w!("example.org"));
                assert!(translate(&msg));
                assert_eq!(b.phase(), Phase::Starting);
                msg.wParam = WPARAM(VK_ESCAPE.0 as usize);
                assert!(translate(&msg));
                assert_eq!(GetWindowTextLengthW(b.parts.address), 0);
                b.choose(CLOSE);
                assert!(
                    PeekMessageW(&mut msg, Some(parent), DISMISS, DISMISS, PM_REMOVE).as_bool()
                );
                assert!(matches_pane(msg.wParam));
                shutdown();
                assert!(!is_open());
                assert!(!matches_pane(msg.wParam));
                assert!(!IsWindow(Some(b.hwnd)).as_bool());
                assert!(IsWindow(Some(parent)).as_bool());
                assert!(!PeekMessageW(&mut msg, None, WM_QUIT, WM_QUIT, PM_NOREMOVE).as_bool());
            }
            DestroyWindow(parent).unwrap();
        }
    }
}
