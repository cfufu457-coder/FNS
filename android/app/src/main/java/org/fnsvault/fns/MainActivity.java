package org.fnsvault.fns;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Offline workspace. Network pages live in the separate :browser profile. */
public class MainActivity extends Activity {
    static final String APP_URL = "https://appassets.androidplatform.net/index.html";
    static final String FONT_CATALOG = "https://fonts.google.com/";
    static final String CREATOR_TWITCH = "https://www.twitch.tv/cfufix_ktf";
    static final int PICK_FILE = 102, SAVE_FILE = 103, NOTIFICATION_PERMISSION = 104;
    static final int MAX_BYTES = 64 * 1024 * 1024;
    private static final int BACKGROUND = Color.rgb(22, 24, 30);
    private final AtomicInteger incoming = new AtomicInteger();
    private final AtomicInteger largeIncoming = new AtomicInteger();

    // A replacement Activity can open before the old writer has released
    // the workspace lock. Serialize both lifetimes without blocking the UI.
    private static final ScheduledThreadPoolExecutor IO = new ScheduledThreadPoolExecutor(1, r -> {
        Thread t = new Thread(r, "fns-android-io");
        t.setDaemon(true);
        return t;
    });
    static {
        IO.setRemoveOnCancelPolicy(true);
        IO.setKeepAliveTime(15, TimeUnit.SECONDS);
        IO.allowCoreThreadTimeOut(true);
    }

    private WorkspaceGlass frame;
    private WebView web;
    private File root;
    private ScheduledFuture<?> replyTimer; // IO thread only
    private int emptyPolls;
    private OfflineSpeech speech;
    private NativeSession session;     // I/O executor only
    private volatile boolean destroyed, trusted, foreground, loaded;
    private volatile BrowserPalette browserPalette = BrowserPalette.DEFAULT;
    private ValueCallback<Uri[]> chooseCallback;
    private SavedDocument saving;
    private long remindersId;
    private long askingCloseAt = -1;
    private AlertDialog forceClose;
    private boolean requestingNotifications;

    private static final class SavedDocument {
        final long id;
        final File file;
        SavedDocument(long id, File file) { this.id = id; this.file = file; }
    }

    protected NativeSession openNative(File dir) throws IOException {
        return new JniSession(dir);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new File(getNoBackupFilesDir(), "fns-workspace");
        frame = new WorkspaceGlass(this, BACKGROUND,
                () -> evaluate("window.__fnsEvent?.('glassChanged');"));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        setContentView(frame);
        installInsets();
        TextView opening = new TextView(this);
        opening.setText(R.string.opening);
        opening.setTextColor(Color.WHITE);
        opening.setGravity(android.view.Gravity.CENTER);
        frame.addView(opening, new FrameLayout.LayoutParams(-1, -1));
        speech = new OfflineSpeech(this, (id, spoken) -> submit(() -> {
            if (session != null) session.completeSpeech(id, spoken);
            replies();
        }));
        IO.execute(() -> {
            if (destroyed) return;
            try {
                session = openNative(root);
                ReminderReceiver.restore(getApplicationContext());
                runOnUiThread(this::openWebView);
            } catch (IOException | RuntimeException | LinkageError failure) {
                runOnUiThread(() -> showFailure("Не удалось открыть FNS. " + failure.getMessage()));
            }
        });
    }

    private void installInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            if (Build.VERSION.SDK_INT < 35) {
                // In edge-to-edge mode our root paints the inset gutters.
                // Preserve the contrast scrim drawn by WorkspaceGlass.
                getWindow().setStatusBarColor(Color.TRANSPARENT);
                getWindow().setNavigationBarColor(Color.TRANSPARENT);
            }
            frame.setOnApplyWindowInsetsListener((v, wi) -> {
                Insets safe = wi.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
                if (v.getPaddingLeft() != safe.left || v.getPaddingTop() != safe.top
                        || v.getPaddingRight() != safe.right || v.getPaddingBottom() != safe.bottom)
                    v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(0,
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            frame.requestApplyInsets();
        } else {
            getWindow().setStatusBarColor(BACKGROUND);
            getWindow().setNavigationBarColor(BACKGROUND);
        }
    }

    private void openWebView() {
        if (destroyed || isFinishing()) return;
        try {
            web = new WebView(this);
            web.setBackgroundColor(BACKGROUND);
            web.setOverScrollMode(View.OVER_SCROLL_NEVER);
            WebView.setWebContentsDebuggingEnabled(false);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(false);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setBlockNetworkLoads(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setSupportMultipleWindows(false);
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setTextZoom(100);
            if (Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(false); // offline-only
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
            web.addJavascriptInterface(new Endpoint(), "__fnsAndroid");
            web.setWebViewClient(new OnlyLocal());
            web.setWebChromeClient(new DocumentPicker());
            web.setDownloadListener((u, ua, cd, mt, l) -> {});
            frame.removeAllViews();
            frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
            web.loadUrl(APP_URL);
        } catch (RuntimeException | LinkageError e) {
            showFailure(getString(R.string.webview_problem) + " " + e.getMessage());
        }
    }

    private WebResourceResponse intercept(String url, String method, boolean mainFrame) {
        if (mainFrame && APP_URL.equals(url) && "GET".equals(method)) {
            try {
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("X-Frame-Options", "DENY");
                headers.put("Referrer-Policy", "no-referrer");
                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers,
                        getAssets().open("index.html"));
            } catch (IOException missing) { /* fail closed */ }
        }
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class OnlyLocal extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return intercept(request.getUrl().toString(), request.getMethod(), request.isForMainFrame());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
            // The one initial page is loaded by the host. A later navigation
            // from document content may never create or replace a page.
            return true;
        }

        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            trusted = view == web && APP_URL.equals(url);
            if (!trusted) view.stopLoading();
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
            if (req.isForMainFrame()) {
                trusted = false;
                showFailure(getString(R.string.webview_problem));
            }
        }

        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            trusted = false;
            if (web == view) {
                frame.removeView(view);
                web = null;
                frame.setGlass(false, 0);
                view.destroy();
            }
            showFailure(getString(R.string.renderer_problem));
            return true;
        }
    }

    public final class Endpoint {
        @JavascriptInterface
        public boolean setBrowserAppearance(String background, String surface, String accent) {
            // The local workspace can supply only three opaque colors. It
            // cannot choose a URL, send content, or query the browser process.
            if (!trusted || !foreground || !loaded || destroyed) return false;
            BrowserPalette appearance = BrowserPalette.parse(background, surface, accent);
            browserPalette = appearance;
            return appearance != BrowserPalette.DEFAULT;
        }

        @JavascriptInterface
        public String readBrowserNotes() {
            return trusted && foreground && loaded && !destroyed
                    ? BrowserNotes.read(getApplicationContext()) : null;
        }

        @JavascriptInterface
        public boolean ackBrowserNotes(String ids) {
            return trusted && foreground && loaded && !destroyed
                    && BrowserNotes.ack(getApplicationContext(), ids);
        }

        @JavascriptInterface
        public void stopSpeech(long through) {
            if (trusted && !destroyed && speech != null) speech.stopThrough(through);
        }

        @JavascriptInterface
        public boolean postMessage(String raw) {
            // This bridge is visible only to the initial offline document
            // (CSP forbids any frames). Do not silently drop exports: unlike
            // other operations, a file picker has no timeout in the renderer.
            if (!trusted || destroyed || raw == null || raw.isEmpty()
                    || raw.length() > 130 * 1024 * 1024) return false;
            boolean large = raw.length() > 64 * 1024;
            if (incoming.incrementAndGet() > 32) { incoming.decrementAndGet(); return false; }
            if (large && largeIncoming.incrementAndGet() > 5) {
                largeIncoming.decrementAndGet();
                incoming.decrementAndGet();
                return false;
            }
            boolean accepted = submit(() -> {
                try {
                    if (session != null) {
                        session.consume(raw);
                        if (!loaded && raw.length() < 1024 && raw.contains("\"cmd\":\"load\"")) loaded = true;
                        pollReplies(true);
                    }
                } finally {
                    if (large) largeIncoming.decrementAndGet();
                    incoming.decrementAndGet();
                }
            });
            if (!accepted) {
                if (large) largeIncoming.decrementAndGet();
                incoming.decrementAndGet();
            }
            return accepted;
        }
    }

    private boolean submit(Runnable task) {
        if (destroyed) return false;
        IO.execute(task);
        return true;
    }

    private void pollReplies(boolean newRequest) {
        if (destroyed || session == null) return;
        if (newRequest && replyTimer != null) replyTimer.cancel(false);
        if (newRequest) emptyPolls = 0;
        replies();
        if (destroyed) return;
        // A quiet background tab no longer wakes this process every 45 ms.
        // Returning to a new request always restarts the fast path.
        int delay = emptyPolls < 16 ? 35 : emptyPolls < 36 ? 160 : foreground ? 700 : 2500;
        replyTimer = IO.schedule(() -> pollReplies(false), delay, TimeUnit.MILLISECONDS);
    }

    private void replies() {
        if (session == null || destroyed) return;
        try {
            for (int i = 0; i < 12; i++) {
                String raw = session.pollReply();
                if (raw == null) {
                    if (i == 0 && emptyPolls < 36) emptyPolls++;
                    break;
                }
                emptyPolls = 0;
                JSONObject event = new JSONObject(raw);
                runOnUiThread(() -> handle(event));
            }
        } catch (Exception e) {
            runOnUiThread(() -> showFailure(getString(R.string.renderer_problem)));
        }
    }

    private void handle(JSONObject command) {
        if (destroyed || !trusted || web == null || isFinishing()) return;
        switch (command.optString("kind")) {
            case "script": evaluate(command.optString("script")); break;
            case "close": finishWorkspace(); break;
            case "cancelClose": cancelClose(); break;
            case "fontCatalog": openExternal(FONT_CATALOG); break;
            case "creatorTwitch": openExternal(CREATOR_TWITCH); break;
            case "openBrowser": openBrowser(); break;
            case "glass":
                long glassId = command.optLong("id");
                WorkspaceGlass.State glass = frame.setGlass(loaded && command.optBoolean("enabled"),
                        command.optInt("blur"));
                submit(() -> {
                    if (session != null) session.completeGlass(glassId, glass.supported, glass.enabled, glass.blur);
                    replies();
                });
                break;
            case "readBrowserPhoto":
                long photoId = command.optLong("id");
                submit(() -> {
                    if (session != null) session.completeBrowserPhoto(photoId, BrowserPhoto.take(getApplicationContext()));
                    replies();
                });
                break;
            case "speak":
                if (speech != null) speech.request(command.optLong("id"),
                        command.optString("text"), command.optString("locale"));
                break;
            case "exactAlarmSettings":
                if (Build.VERSION.SDK_INT >= 31) {
                    try {
                        startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                Uri.parse("package:" + getPackageName())));
                    } catch (ActivityNotFoundException | SecurityException unavailable) {
                        android.widget.Toast.makeText(this, R.string.alarm_settings_problem,
                                android.widget.Toast.LENGTH_LONG).show();
                    }
                }
                break;
            case "export": prepareExport(command); break;
            case "reminders": syncReminders(command.optLong("id"), command.optJSONArray("alarms")); break;
            default: break;
        }
    }

    private void openExternal(String fixedUrl) {
        // Only application constants get here, never a URL from a note or IPC.
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fixedUrl))
                    .addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException missing) {
            android.widget.Toast.makeText(this, fixedUrl, android.widget.Toast.LENGTH_LONG).show();
        }
    }

    private void openBrowser() {
        if (!foreground || !loaded) return;
        if (Build.VERSION.SDK_INT >= 28) {
            // Only primitive chrome colors cross over. No workspace contents,
            // URL, or user-controlled Intent data leave the offline WebView.
            startActivity(browserPalette.putOn(BrowserActivity.tab(this, BrowserActivity.class)));
            return;
        }
        new AlertDialog.Builder(this).setTitle(R.string.browser_title)
                .setMessage(R.string.browser_older_android)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.browser_open_system, (d, w) -> {
                    try {
                        startActivity(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_BROWSER));
                    } catch (ActivityNotFoundException unavailable) {
                        android.widget.Toast.makeText(this, R.string.browser_unavailable,
                                android.widget.Toast.LENGTH_LONG).show();
                    }
                }).show();
    }

    private void evaluate(String script) {
        // Java strings are produced by the Rust escape routine, never by
        // evaluating page input, a file name or imported content directly.
        if (web != null && trusted && !destroyed) web.evaluateJavascript(script, null);
    }

    private static String mime(String filename) {
        if (filename.endsWith(".pdf")) return "application/pdf";
        if (filename.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if (filename.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (filename.endsWith(".txt") || filename.endsWith(".md")) return "text/plain";
        if (filename.endsWith(".json")) return "application/json";
        return null;
    }

    private void prepareExport(JSONObject c) {
        long id = c.optLong("id");
        String name = c.optString("name"), cached = c.optString("file");
        String mime = mime(name);
        if (saving != null || mime == null || !cached.matches("fns-[0-9]+-[0-9]+\\.out")
                || name.length() > 190 || name.contains("/") || name.contains("\\")) {
            finishExport(id, "Недопустимый файл экспорта.", false);
            return;
        }
        File source = new File(new File(root, "android-export"), cached);
        if (!source.isFile() || source.length() > MAX_BYTES || source.length() <= 0) {
            finishExport(id, "Файл экспорта не найден.", false);
            return;
        }
        saving = new SavedDocument(id, source);
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, name)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            startActivityForResult(picker, SAVE_FILE);
        } catch (ActivityNotFoundException unavailable) {
            saving = null;
            finishExport(id, getString(R.string.picker_problem), false);
        }
    }

    private void finishExport(long id, String error, boolean saved) {
        submit(() -> {
            if (session != null) session.completeExport(id, error, saved);
            replies();
        });
    }

    private static Uri pickedUri(Intent data) {
        if (data == null) return null;
        Uri uri = data.getData();
        if (uri == null && data.getClipData() != null && data.getClipData().getItemCount() == 1) {
            uri = data.getClipData().getItemAt(0).getUri();
        }
        return uri;
    }

    private boolean safeDocument(Uri uri) {
        return uri != null && "content".equals(uri.getScheme()) && uri.getAuthority() != null
                && !uri.getAuthority().startsWith(getPackageName());
    }

    private final class DocumentPicker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (!trusted || view != web || destroyed || saving != null || chooseCallback != null
                    || params.getMode() != FileChooserParams.MODE_OPEN) {
                done.onReceiveValue(null);
                return true;
            }
            String type = "*/*";
            String[] types = params.getAcceptTypes();
            if (types != null && types.length == 1 && types[0] != null && types[0].startsWith("image/")) {
                type = types[0];
            }
            // Keep JSON and fonts selectable even when a provider reports
            // application/octet-stream. The renderer validates actual bytes.
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            chooseCallback = done;
            try {
                startActivityForResult(picker, PICK_FILE);
            } catch (ActivityNotFoundException missing) {
                chooseCallback = null;
                done.onReceiveValue(null);
                android.widget.Toast.makeText(MainActivity.this, R.string.picker_problem,
                        android.widget.Toast.LENGTH_LONG).show();
            }
            return true;
        }

        @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, android.os.Message result) {
            return false;
        }

        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK ? pickedUri(data) : null;
        if (requestCode == PICK_FILE) {
            ValueCallback<Uri[]> callback = chooseCallback;
            chooseCallback = null;
            if (callback != null) callback.onReceiveValue(
                    safeDocument(uri) && data != null &&
                    (data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0 ? new Uri[]{uri} : null);
        } else if (requestCode == SAVE_FILE) {
            SavedDocument chosen = saving;
            saving = null;
            if (chosen == null) return;
            if (uri == null) {
                finishExport(chosen.id, null, false);
                return;
            }
            if (!safeDocument(uri) || data == null || (data.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
                finishExport(chosen.id, "Недопустимое место сохранения.", false);
                return;
            }
            submit(() -> {
                String error = null;
                try (FileInputStream in = new FileInputStream(chosen.file);
                     OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new IOException("Хранилище недоступно");
                    byte[] buffer = new byte[65536];
                    long total = 0;
                    for (int n; (n = in.read(buffer)) != -1;) {
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("Файл слишком большой");
                        out.write(buffer, 0, n);
                    }
                    out.flush();
                } catch (IOException | SecurityException e) {
                    error = "Не удалось записать файл: " + e.getMessage();
                }
                if (session != null) session.completeExport(chosen.id, error, error == null);
                replies();
            });
        }
    }

    private void syncReminders(long id, JSONArray alarms) {
        if (alarms == null) return;
        remindersId = id;
        boolean shouldAsk = alarms.length() > 0 && Build.VERSION.SDK_INT >= 33 && foreground &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                !getPreferences(MODE_PRIVATE).getBoolean("asked_reminders", false);
        submit(() -> {
            String state;
            try {
                state = ReminderReceiver.sync(getApplicationContext(), alarms).toString();
            } catch (Exception invalid) {
                state = "{\"available\":false,\"exact\":false}";
            }
            if (!shouldAsk && session != null) session.completeReminders(id, state);
            if (shouldAsk) runOnUiThread(() -> {
                if (!destroyed && !requestingNotifications) {
                    requestingNotifications = true;
                    getPreferences(MODE_PRIVATE).edit().putBoolean("asked_reminders", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION);
                }
            });
            replies();
        });
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] result) {
        super.onRequestPermissionsResult(code, permissions, result);
        if (code != NOTIFICATION_PERMISSION) return;
        requestingNotifications = false;
        long id = remindersId;
        submit(() -> {
            ReminderReceiver.restore(getApplicationContext());
            if (session != null) session.completeReminders(id, "{\"available\":" +
                    ReminderReceiver.permitted(getApplicationContext()) + ",\"exact\":" +
                    ReminderReceiver.exact(getApplicationContext()) + ",\"canRequestExact\":" +
                    (Build.VERSION.SDK_INT >= 31) + "}");
            replies();
        });
    }

    @Override public void onMultiWindowModeChanged(boolean multi) {
        super.onMultiWindowModeChanged(multi);
        if (frame != null) frame.refresh();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (speech != null) speech.foreground(true);
        if (web != null) web.onResume();
        if (frame != null) frame.refresh();
        evaluate("window.__fnsEvent?.('focus');window.__fnsEvent?.('browserNote');");
        submit(() -> ReminderReceiver.restore(getApplicationContext()));
    }

    @Override protected void onPause() {
        foreground = false;
        if (speech != null) speech.foreground(false);
        evaluate("window.__fnsEvent?.('suspend');");
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (!trusted || !loaded || web == null) {
            finishWorkspace();
            return;
        }
        // Start the deadline before calling into WebView: a stalled renderer
        // may never return a callback. Repeated Back must not postpone it.
        long now = SystemClock.elapsedRealtime();
        if (askingCloseAt >= 0) {
            if (now - askingCloseAt < 15000L || forceClose != null) return;
            forceClose = new AlertDialog.Builder(this).setTitle(R.string.app_name)
                    .setMessage(R.string.confirm_force_close)
                    .setNegativeButton(android.R.string.cancel, (d,w) -> cancelClose())
                    .setOnCancelListener(d -> cancelClose())
                    .setPositiveButton(R.string.force_close, (d,w) -> finishWorkspace()).create();
            forceClose.show();
            return;
        }
        askingCloseAt = now;
        web.evaluateJavascript("(function(){if(window.__fnsBackNative?.()===true)return true;"
                + "window.__fnsEvent?.('close');return false;})()", handled -> {
            if (askingCloseAt == now && "true".equals(handled)) cancelClose();
        });
    }

    private void cancelClose() {
        askingCloseAt = -1;
        if (forceClose != null) {
            forceClose.dismiss();
            forceClose = null;
        }
    }

    private void finishWorkspace() {
        // A retained browser tab can sit below the board. Once the normal FNS
        // save/close flow completes, do not reveal it again on app exit.
        if (isTaskRoot()) finish();
        else finishAffinity();
    }

    private void showFailure(String message) {
        if (!destroyed && !isFinishing()) {
            new AlertDialog.Builder(this).setTitle(R.string.app_name).setMessage(message)
                    .setPositiveButton(android.R.string.ok, (d, w) -> finishWorkspace())
                    .setOnCancelListener(d -> finishWorkspace()).show();
        }
    }

    @Override protected void onDestroy() {
        destroyed = true;
        trusted = false;
        cancelClose();
        if (frame != null) frame.close();
        if (speech != null) speech.close();
        if (chooseCallback != null) chooseCallback.onReceiveValue(null);
        chooseCallback = null;
        if (web != null) {
            web.removeJavascriptInterface("__fnsAndroid");
            web.stopLoading();
            frame.removeView(web);
            web.destroy();
            web = null;
        }
        IO.execute(() -> {
            if (replyTimer != null) { replyTimer.cancel(false); replyTimer = null; }
            if (session != null) { session.finish(); session = null; }
        });
        super.onDestroy();
    }
}
