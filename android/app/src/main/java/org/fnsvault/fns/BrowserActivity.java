package org.fnsvault.fns;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ClientCertRequest;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.HttpAuthHandler;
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
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayInputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/** Networked pages run in a different process and WebView profile. This
 * activity never installs a Java bridge or opens Rust/notes/storage code. */
public class BrowserActivity extends Activity {
    static final String PROFILE_SUFFIX = "fns_browser";
    private static boolean profileConfigured; // only the browser process
    private static final int BAR = Color.rgb(28, 17, 47);
    private static final int BUTTON = Color.rgb(46, 31, 69);
    private static final int INK = Color.rgb(243, 236, 255);
    private static final int SUBTLE = Color.rgb(199, 183, 223);
    private static final int WARNING = Color.rgb(255, 202, 126);

    private LinearLayout surface;
    private FrameLayout content;
    private EditText address;
    private TextView security;
    private TextView empty;
    private ProgressBar progress;
    private Button back, forward, reload;
    private WebView web;
    private final ExecutorService photoWorker = Executors.newSingleThreadExecutor();
    private final AtomicLong photoGeneration = new AtomicLong();

    /** Fails closed if a platform cannot give this process its own profile. */
    protected boolean configureProfile() {
        if (Build.VERSION.SDK_INT < 28 ||
            !(getPackageName() + ":browser").equals(Application.getProcessName())) return false;
        if (!profileConfigured) {
            WebView.setDataDirectorySuffix(PROFILE_SUFFIX);
            profileConfigured = true;
        }
        return true;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            if (!configureProfile()) {
                closeOnError(R.string.browser_unavailable);
                return;
            }
            buildShell();
            initWebView();
            if (state != null) {
                Bundle history = state.getBundle("browserHistory");
                if (history != null && web.restoreState(history) != null) {
                    empty.setVisibility(View.GONE);
                    web.setVisibility(View.VISIBLE);
                    updatePage(web.getUrl());
                }
            }
        } catch (RuntimeException | LinkageError e) {
            closeOnError(R.string.browser_unavailable);
        }
    }

    private int dp(int px) { return Math.round(px * getResources().getDisplayMetrics().density); }

    private void buildShell() {
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        surface = new LinearLayout(this);
        surface.setBackgroundColor(BAR);
        surface.setOrientation(LinearLayout.VERTICAL);
        surface.setFocusableInTouchMode(true);
        setContentView(surface);
        installInsets();

        LinearLayout row = row();
        Button close = button(R.id.browser_close, "‹ FNS", R.string.browser_close, this::finish);
        row.addView(close, new LinearLayout.LayoutParams(dp(64), dp(44)));
        address = new EditText(this);
        address.setId(R.id.browser_address);
        address.setContentDescription(getString(R.string.browser_address));
        address.setSingleLine(true);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setSelectAllOnFocus(true);
        address.setHint(R.string.browser_address_hint);
        address.setGravity(Gravity.CENTER_VERTICAL);
        address.setTextSize(15);
        address.setTextColor(INK);
        address.setHintTextColor(SUBTLE);
        address.setBackgroundColor(BUTTON);
        address.setPadding(dp(9), 0, dp(9), 0);
        address.setOnEditorActionListener((v, action, event) -> {
            boolean enter = event != null && event.getAction() == android.view.KeyEvent.ACTION_UP
                    && event.getKeyCode() == android.view.KeyEvent.KEYCODE_ENTER;
            if (action == EditorInfo.IME_ACTION_GO || enter) { submitAddress(); return true; }
            return false;
        });
        row.addView(address, new LinearLayout.LayoutParams(0, dp(44), 1));
        row.addView(button(R.id.browser_go, "↵", R.string.browser_go, this::submitAddress),
                new LinearLayout.LayoutParams(dp(46), dp(44)));
        surface.addView(row);

        LinearLayout controls = row();
        back = button(R.id.browser_back, "←", R.string.browser_back, () -> {
            if (web != null && web.canGoBack()) web.goBack();
        });
        forward = button(R.id.browser_forward, "→", R.string.browser_forward, () -> {
            if (web != null && web.canGoForward()) web.goForward();
        });
        reload = button(R.id.browser_reload, "↻", R.string.browser_reload, () -> {
            if (web != null && BrowserAddress.fromNavigation(web.getUrl()) != null) web.reload();
        });
        controls.addView(back, new LinearLayout.LayoutParams(dp(42), dp(38)));
        controls.addView(forward, new LinearLayout.LayoutParams(dp(42), dp(38)));
        controls.addView(reload, new LinearLayout.LayoutParams(dp(42), dp(38)));
        security = new TextView(this);
        security.setId(R.id.browser_security);
        security.setGravity(Gravity.CENTER_VERTICAL);
        security.setTextSize(12);
        security.setMaxLines(1);
        security.setEllipsize(android.text.TextUtils.TruncateAt.END);
        security.setPadding(dp(7), 0, dp(7), 0);
        controls.addView(security, new LinearLayout.LayoutParams(0, dp(38), 1));
        surface.addView(controls);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setVisibility(View.INVISIBLE);
        surface.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        content = new FrameLayout(this);
        content.setBackgroundColor(BAR);
        surface.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        empty = new TextView(this);
        empty.setGravity(Gravity.CENTER);
        empty.setText(R.string.browser_empty);
        empty.setTextColor(INK);
        empty.setTextSize(18);
        empty.setPadding(dp(24), dp(14), dp(24), dp(14));
        content.addView(empty, new FrameLayout.LayoutParams(-1, -1));
        updatePage(null);
        surface.requestFocus();
    }

    private LinearLayout row() {
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.setPadding(dp(5), dp(3), dp(5), 0);
        line.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
        return line;
    }

    private Button button(int id, String label, int labelResource, Runnable press) {
        Button b = new Button(this);
        b.setId(id);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(INK);
        b.setContentDescription(getString(labelResource));
        b.setTextSize(15);
        b.setMinimumWidth(0);
        b.setMinWidth(0);
        b.setPadding(dp(2), 0, dp(2), 0);
        b.setOnClickListener(v -> press.run());
        return b;
    }

    private void installInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            surface.setOnApplyWindowInsetsListener((view, inset) -> {
                Insets bars = inset.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = inset.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(0,
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            surface.requestApplyInsets();
        } else {
            getWindow().setStatusBarColor(BAR);
            getWindow().setNavigationBarColor(BAR);
        }
    }

    @SuppressWarnings("deprecation") // Explicitly disable the legacy file settings, too.
    private void initWebView() {
        web = new WebView(this);
        web.setId(R.id.browser_content);
        web.setVisibility(View.INVISIBLE);
        web.setBackgroundColor(Color.WHITE);
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setBlockNetworkLoads(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        // Dispatch target=_blank to onCreateWindow and refuse it, rather than
        // replacing the current page with a popup's contents.
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        if (Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebClient());
        web.setWebChromeClient(new ChromeControls());
        web.setDownloadListener((u, ua, cd, mt, l) ->
                Toast.makeText(this, R.string.browser_no_downloads, Toast.LENGTH_SHORT).show());
        web.setOnLongClickListener(view -> imageMenu());
        content.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private boolean imageMenu() {
        WebView view = web;
        if (view == null) return false;
        WebView.HitTestResult hit = view.getHitTestResult();
        if (hit == null || (hit.getType() != WebView.HitTestResult.IMAGE_TYPE &&
                hit.getType() != WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) return false;
        String page = view.getUrl();
        if (BrowserAddress.fromNavigation(page) == null) return false;
        if (hit.getType() == WebView.HitTestResult.IMAGE_TYPE && hit.getExtra() != null) {
            confirmImage(view, page, hit.getExtra());
        } else {
            String fallback = hit.getExtra();
            Handler href = new Handler(Looper.getMainLooper(), message -> {
                confirmImage(view, page, message.getData().getString("src", fallback));
                return true;
            });
            view.requestFocusNodeHref(href.obtainMessage());
        }
        return true;
    }

    private void confirmImage(WebView view, String page, String selected) {
        if (view != web || isFinishing() || !page.equals(view.getUrl())) return;
        if (selected == null || selected.isEmpty() || selected.length() > 4096) {
            photoMessage(false);
            return;
        }
        new AlertDialog.Builder(this).setTitle(R.string.browser_photo)
                .setItems(new String[]{getString(R.string.browser_photo_copy)}, (d, n) -> copyImage(view, page, selected))
                .setNegativeButton(android.R.string.cancel, null).show();
    }

    private void copyImage(WebView view, String page, String selected) {
        if (view != web || isFinishing() || !page.equals(view.getUrl())) return;
        long sequence = photoGeneration.incrementAndGet();
        // Read pixels already decoded by the selected tab. No HTTP client,
        // credentials, cross-origin exception, or JavaScript interface. Canvas
        // tainting stops images that the site cannot itself read.
        String js = "(function(target,page){try{if(location.href!==page)return null;"
                + "const src=new URL(target,document.baseURI).href,rows=document.images;"
                + "for(let i=0;i<Math.min(rows.length,12000);i++){const img=rows[i];"
                + "if(img.currentSrc!==src&&img.src!==src)continue;"
                + "if(!img.complete||!img.naturalWidth||!img.naturalHeight)continue;"
                + "const k=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));"
                + "const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*k));"
                + "c.height=Math.max(1,Math.round(img.naturalHeight*k));"
                + "c.getContext('2d',{alpha:false}).drawImage(img,0,0,c.width,c.height);"
                + "const d=c.toDataURL('image/jpeg',.84);"
                + "return typeof d==='string'&&d.length<" + BrowserPhoto.MAX_CANVAS_CHARS + "?d:null;"
                + "}return null;}catch(_){return null;}})("
                + JSONObject.quote(selected) + "," + JSONObject.quote(page) + ")";
        view.evaluateJavascript(js, answer -> {
            if (sequence != photoGeneration.get() || view != web || isFinishing() || !page.equals(view.getUrl())) return;
            if (answer == null || answer.length() > BrowserPhoto.MAX_CANVAS_CHARS + 4 || "null".equals(answer)) {
                photoMessage(false);
                return;
            }
            photoWorker.execute(() -> {
                boolean copied = false;
                try {
                    Object decoded = new JSONTokener(answer).nextValue();
                    if (decoded instanceof String && sequence == photoGeneration.get()) {
                        copied = BrowserPhoto.stage(getApplicationContext(), (String) decoded);
                    }
                } catch (org.json.JSONException invalid) { /* renderer data is not trusted */ }
                final boolean finished = copied;
                runOnUiThread(() -> { if (!isFinishing() && sequence == photoGeneration.get()) photoMessage(finished); });
            });
        });
    }

    private void photoMessage(boolean done) {
        Toast.makeText(this, done ? R.string.browser_photo_done : R.string.browser_photo_unavailable,
                Toast.LENGTH_LONG).show();
    }

    void submitAddress() {
        if (web == null) return;
        String valid = BrowserAddress.fromInput(address.getText().toString());
        if (valid == null) {
            address.setError(getString(R.string.browser_bad_address));
            return;
        }
        address.setError(null);
        address.setText(valid);
        InputMethodManager keyboard = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (keyboard != null) keyboard.hideSoftInputFromWindow(address.getWindowToken(), 0);
        address.clearFocus();
        empty.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.requestFocus();
        web.loadUrl(valid);
        updatePage(valid);
    }

    private void updatePage(String url) {
        if (security == null) return;
        String valid = BrowserAddress.fromNavigation(url);
        if (valid == null) {
            security.setTextColor(SUBTLE);
            security.setText(R.string.browser_page_idle);
        } else {
            Uri site = Uri.parse(valid);
            security.setTextColor(SUBTLE);
            security.setText(getString(R.string.browser_https, site.getHost()));
            if (!address.hasFocus()) address.setText(valid);
        }
        back.setEnabled(web != null && web.canGoBack());
        forward.setEnabled(web != null && web.canGoForward());
        reload.setEnabled(valid != null);
    }

    private final class WebClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
            boolean block = BrowserAddress.fromNavigation(request.getUrl().toString()) == null;
            if (block && request.isForMainFrame()) {
                Toast.makeText(BrowserActivity.this, R.string.browser_bad_address, Toast.LENGTH_SHORT).show();
            }
            return block;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView w, String address) {
            return BrowserAddress.fromNavigation(address) == null;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            if ("https".equalsIgnoreCase(scheme)
                && (!request.isForMainFrame() ||
                    BrowserAddress.fromNavigation(request.getUrl().toString()) != null)) {
                return null;
            }
            if (!request.isForMainFrame() && ("data".equalsIgnoreCase(scheme) || "blob".equalsIgnoreCase(scheme))) {
                return null;  // images/scripts owned by the web renderer, never a host document
            }
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onPageStarted(WebView w, String url, android.graphics.Bitmap icon) {
            if (BrowserAddress.fromNavigation(url) == null) w.stopLoading();
            else updatePage(url);
        }

        @Override public void onPageFinished(WebView w, String url) { updatePage(url); }

        @Override public void doUpdateVisitedHistory(WebView w, String url, boolean refresh) { updatePage(url); }

        @Override public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                security.setTextColor(WARNING);
                security.setText(R.string.browser_load_error);
            }
        }

        @Override public void onReceivedSslError(WebView w, SslErrorHandler error, SslError detail) {
            error.cancel();
            security.setTextColor(WARNING);
            security.setText(R.string.browser_cert_error);
        }

        @Override public void onReceivedClientCertRequest(WebView w, ClientCertRequest request) {
            request.cancel();
        }

        @Override public void onReceivedHttpAuthRequest(WebView w, HttpAuthHandler handler, String host, String realm) {
            handler.cancel();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail info) {
            if (web == view) {
                content.removeView(view);
                web = null;
                view.destroy();
            }
            closeOnError(R.string.browser_load_error);
            return true;
        }
    }

    private final class ChromeControls extends WebChromeClient {
        @Override public void onProgressChanged(WebView view, int value) {
            progress.setVisibility(value >= 100 ? View.INVISIBLE : View.VISIBLE);
            progress.setProgress(value);
        }

        @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture,
                                                android.os.Message result) { return false; }
        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, false, false);
        }

        @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback,
                                                    FileChooserParams params) {
            callback.onReceiveValue(null);
            return true;
        }
        @Override public boolean onJsAlert(WebView v, String url, String msg, android.webkit.JsResult result) {
            result.cancel();
            return true;
        }
        @Override public boolean onJsConfirm(WebView v, String url, String msg, android.webkit.JsResult result) {
            result.cancel();
            return true;
        }
        @Override public boolean onJsPrompt(WebView v, String url, String msg, String value, android.webkit.JsPromptResult result) {
            result.cancel();
            return true;
        }
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null && BrowserAddress.fromNavigation(web.getUrl()) != null) {
            Bundle history = new Bundle();
            if (web.saveState(history) != null) out.putBundle("browserHistory", history);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        photoGeneration.incrementAndGet();
        photoWorker.shutdownNow();
        if (web != null) {
            web.stopLoading();
            content.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private void closeOnError(int message) {
        if (!isFinishing()) new AlertDialog.Builder(this).setTitle(R.string.browser_title)
                .setMessage(message).setPositiveButton(android.R.string.ok, (d, w) -> finish())
                .setOnCancelListener(d -> finish()).show();
    }
}
