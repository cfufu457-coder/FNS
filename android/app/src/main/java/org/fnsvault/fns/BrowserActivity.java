package org.fnsvault.fns;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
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
import android.widget.ScrollView;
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
 * activity never installs a Java bridge or opens the FNS workspace. */
public class BrowserActivity extends Activity {
    static final String PROFILE_SUFFIX = "fns_browser";
    private static boolean profileConfigured; // only the browser process
    private static final int UNLOCK_VAULT = 604;
    private BrowserPalette palette = BrowserPalette.DEFAULT;

    private LinearLayout surface, controls;
    private TabHeader header;
    private FrameLayout content;
    private EditText address;
    private boolean typing;
    private TextView security;
    private View empty;
    private Button note;
    private ProgressBar progress;
    private Button back, forward, reload, vault;
    private WebView web;
    private String committedOrigin, vaultOrigin;
    private boolean browserForeground, pageFailed;
    private long navigationId, vaultNavigationId;
    private Runnable vaultAction;
    private AlertDialog secretDialog, noteDialog;
    private final ExecutorService handoffWorker = Executors.newSingleThreadExecutor();
    private final AtomicLong photoGeneration = new AtomicLong();

    /** Two destinations in one task, not two launcher windows. Keep the
     * browser process alive when switching; never pass a URL or page state
     * back to the app. A close action still discards the tab. */
    static Intent tab(Activity host, Class<? extends Activity> destination) {
        return new Intent(host, destination).addFlags(
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_NO_ANIMATION);
    }

    private void switchToWorkspace() {
        if (!browserForeground || isFinishing() || isDestroyed()) return;
        // A pending credential action belongs to the old foreground session.
        ++navigationId;
        vaultAction = null;
        vaultOrigin = null;
        dismissSecret();
        startActivity(tab(this, MainActivity.class));
    }

    @SuppressWarnings("deprecation")
    private void closeTab() {
        finish();
        if (Build.VERSION.SDK_INT < 34) overridePendingTransition(0, 0);
    }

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
        if (Build.VERSION.SDK_INT >= 34) overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0);
        palette = BrowserPalette.from(getIntent());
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
            // Hold an unfinished quick note in this process only. Neither
            // the site's WebView nor the OS saved-state bundle receives it.
            Object draft = getLastNonConfigurationInstance();
            if (draft instanceof String) quickNote((String) draft);
        } catch (RuntimeException | LinkageError e) {
            closeOnError(R.string.browser_unavailable);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        BrowserPalette next = BrowserPalette.from(intent);
        if (web == null || (next.base == palette.base && next.panel == palette.panel
                && next.accent == palette.accent)) return;
        // Recreate only native controls after a theme change. Never reload
        // the page (which could resubmit a form), persist it or share its URL.
        String input = address.getText().toString();
        CharSequence status = security.getText();
        boolean warning = security.getCurrentTextColor() == palette.warning;
        int loading = progress.getVisibility(), percent = progress.getProgress();
        content.removeView(web);
        palette = next;
        buildShell();
        content.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
        if (web.getVisibility() == View.VISIBLE) empty.setVisibility(View.GONE);
        updatePage(web.getUrl());
        address.setText(input);
        security.setText(status);
        if (warning) security.setTextColor(palette.warning);
        progress.setProgress(percent);
        progress.setVisibility(loading);
    }

    private int dp(int px) { return Math.round(px * getResources().getDisplayMetrics().density); }

    private void buildShell() {
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        typing = false;
        surface = new LinearLayout(this) {
            @Override protected void onMeasure(int width, int height) {
                // In landscape an open keyboard can leave less than 200 dp.
                // Keep the address and site identity visible; give the rest to the page.
                if (controls != null && note != null && MeasureSpec.getMode(height) != MeasureSpec.UNSPECIFIED) {
                    int available = MeasureSpec.getSize(height) - getPaddingTop() - getPaddingBottom();
                    int usableWidth = MeasureSpec.getSize(width) - getPaddingLeft() - getPaddingRight();
                    header.compact = typing || available < dp(435);
                    fitControls(usableWidth);
                    controls.setVisibility(available < dp(260) ? GONE : VISIBLE);
                    note.setVisibility(typing || available < dp(usableWidth < dp(560) ? 375 : 260) ? GONE : VISIBLE);
                }
                super.onMeasure(width, height);
            }
        };
        surface.setBackgroundColor(palette.base);
        surface.setOrientation(LinearLayout.VERTICAL);
        surface.setFocusableInTouchMode(true);
        setContentView(surface);
        installInsets();

        LinearLayout search = row();
        search.setBackground(round(palette.panel, 16, palette.border));
        search.setPaddingRelative(dp(12), dp(3), dp(3), dp(3));
        address = new EditText(this);
        address.setId(R.id.browser_address);
        address.setSaveEnabled(false); // Keep unsubmitted queries out of system state.
        address.setContentDescription(getString(R.string.browser_address));
        address.setSingleLine(true);
        address.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
                | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        address.setInputType(InputType.TYPE_CLASS_TEXT);
        address.setSelectAllOnFocus(true);
        // Provider name stays in the landing copy; the compact field uses
        // a true localized prompt rather than changing words based on width.
        address.setHint(R.string.browser_address_prompt);
        address.setEllipsize(android.text.TextUtils.TruncateAt.END);
        address.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_LTR); // Keep URLs LTR without reversing RTL searches.
        address.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        address.setTextSize(16);
        address.setTextColor(palette.panelInk);
        address.setHintTextColor(palette.panelMuted);
        address.setBackground(null);
        address.setPaddingRelative(0, 0, dp(4), 0);
        address.setMinHeight(dp(48));
        address.setOnFocusChangeListener((v, focused) ->
                search.setBackground(round(palette.panel, 16, focused ? palette.panelFocus : palette.border)));
        address.setOnEditorActionListener((v, action, event) -> {
            if (event != null && (event.getKeyCode() == android.view.KeyEvent.KEYCODE_ENTER
                    || event.getKeyCode() == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER)) {
                if (event.getAction() == android.view.KeyEvent.ACTION_UP && !event.isCanceled()) submitAddress();
                return true; // Consume both halves. Never navigate twice on a hardware IME action.
            }
            if (event == null && (action == EditorInfo.IME_ACTION_GO || action == EditorInfo.IME_ACTION_DONE)) {
                submitAddress();
                return true;
            }
            return false;
        });
        search.addView(address, new LinearLayout.LayoutParams(0, -2, 1));
        Button go = iconButton(R.id.browser_go, R.string.browser_go, this::submitAddress);
        go.setBackground(tappable(palette.accent, 13, palette.accentBorder(palette.panel)));
        go.setTextColor(palette.onAccent);
        search.addView(go, new LinearLayout.LayoutParams(dp(48), dp(48)));
        header = new TabHeader(search);
        surface.addView(header, new LinearLayout.LayoutParams(-1, -2));

        security = new TextView(this);
        security.setId(R.id.browser_security);
        security.setGravity(Gravity.CENTER);
        security.setTextSize(12);
        security.setMaxLines(1);
        // Show the domain suffix, not just the first few labels of long hosts.
        security.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        security.setTextDirection(View.TEXT_DIRECTION_LTR);
        security.setPadding(dp(12), dp(5), dp(12), dp(5));
        surface.addView(security, new LinearLayout.LayoutParams(-1, -2));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(palette.progress));
        progress.setVisibility(View.INVISIBLE);
        surface.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        content = new FrameLayout(this);
        content.setBackgroundColor(palette.base);
        surface.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        empty = landingPage();
        content.addView(empty, new FrameLayout.LayoutParams(-1, -1));

        // The native note action stays over the site. Browser navigation and
        // passwords live outside WebView so they can't cover website controls.
        note = button(R.id.browser_quick_note, getString(R.string.browser_quick_note),
                R.string.browser_quick_note, this::quickNote);
        note.setBackground(tappable(palette.accent, 18, palette.accentBorder(palette.base)));
        note.setTextColor(palette.onAccent);
        labelIcon(note, R.id.browser_quick_note, palette.onAccent);
        note.setPadding(dp(18), dp(10), dp(18), dp(10));
        note.setMinimumHeight(dp(52));
        note.setElevation(dp(6));
        FrameLayout.LayoutParams floating = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.END);
        floating.setMarginEnd(dp(14));
        floating.bottomMargin = dp(14);
        content.addView(note, floating);

        controls = row();
        controls.setBackgroundColor(palette.panel);
        controls.setPadding(dp(8), dp(6), dp(8), dp(6));
        back = iconButton(R.id.browser_back, R.string.browser_back, () -> {
            if (web != null && web.canGoBack()) web.goBack();
        });
        forward = iconButton(R.id.browser_forward, R.string.browser_forward, () -> {
            if (web != null && web.canGoForward()) web.goForward();
        });
        reload = iconButton(R.id.browser_reload, R.string.browser_reload, () -> {
            if (web != null && BrowserAddress.fromNavigation(web.getUrl()) != null) web.reload();
        });
        for (Button action : new Button[]{back, forward, reload}) {
            controls.addView(action, new LinearLayout.LayoutParams(0, dp(48), 1));
        }
        vault = button(R.id.browser_passwords, getString(R.string.browser_vault),
                R.string.browser_vault, this::passwords);
        vault.setBackground(tappable(palette.button, 14));
        vault.setTextColor(palette.buttonInk);
        vault.setTooltipText(getString(R.string.browser_vault));
        vault.setPadding(dp(10), 0, dp(10), 0);
        labelIcon(vault, R.id.browser_passwords, palette.buttonInk);
        vault.setAutoSizeTextTypeUniformWithConfiguration(10, 15, 1, TypedValue.COMPLEX_UNIT_SP);
        LinearLayout.LayoutParams slot = new LinearLayout.LayoutParams(dp(132), dp(48));
        slot.setMarginStart(dp(6));
        controls.addView(vault, slot);
        surface.addView(controls);
        updatePage(null);
        surface.requestFocus();
    }

    private boolean fitsLabel(TextView view, String text, int width) {
        Paint probe = new Paint(view.getPaint());
        probe.setTextSize(view.getAutoSizeMinTextSize());
        return probe.measureText(text) <= width - dp(2);
    }

    // At 240 dp a fixed 132 dp password button used to leave three
    // 28 dp buttons. Reserve the touch targets first, then fit the label.
    private void fitControls(int width) {
        if (vault == null) return;
        LinearLayout.LayoutParams slot = (LinearLayout.LayoutParams) vault.getLayoutParams();
        int room = width - controls.getPaddingLeft() - controls.getPaddingRight()
                - slot.getMarginStart() - 3 * dp(48);
        int target = Math.max(dp(48), Math.min(dp(132), room));
        String label = getString(R.string.browser_vault);
        boolean iconOnly = !fitsLabel(vault, label, target - dp(47));
        String next = iconOnly ? "" : label;
        if (target == slot.width && next.contentEquals(vault.getText())) return;
        slot.width = target;
        vault.setText(next);
        vault.setCompoundDrawablePadding(iconOnly ? 0 : dp(7));
        int pad = iconOnly ? (target - dp(20)) / 2 : dp(10);
        vault.setPadding(pad, 0, pad, 0);
    }

    /** A two-tab strip on phones becomes a single line next to the address
     * field in landscape or with the keyboard up. Every target stays 48 dp. */
    private final class TabHeader extends FrameLayout {
        private final View search;
        private final TextView active;
        private final Button workspace, close;
        private boolean compact, singleRow;

        TabHeader(View search) {
            super(BrowserActivity.this);
            this.search = search;
            workspace = button(R.id.browser_workspace, getString(R.string.browser_workspace),
                    R.string.browser_switch, BrowserActivity.this::switchToWorkspace);
            workspace.setTextColor(palette.baseInk);
            workspace.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            workspace.setTooltipText(getString(R.string.browser_switch));
            workspace.setPadding(dp(7), 0, dp(2), 0);
            workspace.setAutoSizeTextTypeUniformWithConfiguration(10, 15, 1, TypedValue.COMPLEX_UNIT_SP);
            labelIcon(workspace, R.id.browser_workspace, palette.baseMuted);
            addView(workspace);
            active = new TextView(getContext());
            active.setId(R.id.browser_tab);
            active.setText(R.string.browser_tab);
            active.setContentDescription(getString(R.string.browser_tab));
            active.setSingleLine(true);
            active.setHorizontallyScrolling(false);
            active.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            active.setBackground(round(palette.panel, 14, 0));
            active.setPaddingRelative(dp(13), 0, dp(48), 0);
            active.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            active.setAutoSizeTextTypeUniformWithConfiguration(10, 15, 1, TypedValue.COMPLEX_UNIT_SP);
            active.setTextColor(palette.panelInk);
            active.setSelected(true);
            labelIcon(active, R.id.browser_tab, palette.panelFocus);
            addView(active);
            close = iconButton(R.id.browser_close, R.string.browser_close, BrowserActivity.this::closeTab);
            addView(close);
            addView(search);
        }

        private void size(View view, int width, int height) {
            view.measure(MeasureSpec.makeMeasureSpec(Math.max(0, width), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY));
        }

        @Override protected void onMeasure(int width, int height) {
            int w = MeasureSpec.getSize(width), hit = dp(48);
            singleRow = compact || w >= dp(720);
            boolean narrow = singleRow && w < dp(470);
            int side = singleRow ? dp(6) : dp(12);
            int tab = narrow ? hit : Math.min(dp(124), Math.round((w - 2 * side) * .405f));
            String label = getString(R.string.browser_workspace);
            if (!fitsLabel(workspace, label, tab - dp(36))) label = getString(R.string.app_name);
            if (narrow || !fitsLabel(workspace, label, tab - dp(36))) label = "";
            if (!label.contentEquals(workspace.getText())) workspace.setText(label);
            workspace.setPaddingRelative(label.isEmpty() ? (tab - dp(20))/2 : dp(7), 0, dp(2), 0);
            size(workspace, tab, hit);
            size(close, hit, hit);
            active.setVisibility(singleRow ? GONE : VISIBLE);
            if (!singleRow) {
                int available = w - 2 * side - tab - dp(6);
                String title = getString(R.string.browser_tab);
                boolean textOnly = !fitsLabel(active, title, available - dp(88));
                if (textOnly && !fitsLabel(active, title, available - dp(61))) {
                    textOnly = false;
                    title = "";
                }
                if (!title.contentEquals(active.getText())) active.setText(title);
                if (textOnly && active.getCompoundDrawablesRelative()[0] != null)
                    active.setCompoundDrawablesRelative(null, null, null, null);
                else if (!textOnly && active.getCompoundDrawablesRelative()[0] == null)
                    labelIcon(active, R.id.browser_tab, palette.panelFocus);
                size(active, available, hit);
            }
            int tint = singleRow ? palette.baseMuted : palette.panelMuted;
            if (close.getCurrentTextColor() != tint) close.setTextColor(tint);
            int field = w - 2 * side - (singleRow ? tab + hit + dp(8) : 0);
            search.measure(MeasureSpec.makeMeasureSpec(Math.max(field, 0), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            setMeasuredDimension(w, search.getMeasuredHeight() + (singleRow ? dp(5) : dp(14) + hit));
        }

        @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
            int w = right - left, hit = dp(48), side = singleRow ? dp(6) : dp(12);
            int y = singleRow ? dp(5) + (search.getMeasuredHeight() - hit) / 2 : dp(6);
            int tabEnd = side + workspace.getMeasuredWidth();
            place(workspace, side, y, tabEnd, y + hit, w);
            if (!singleRow) place(active, tabEnd + dp(6), y, w - side, y + hit, w);
            place(close, w - side - hit, y, w - side, y + hit, w);
            int x = singleRow ? tabEnd + dp(4) : side;
            place(search, x, getMeasuredHeight() - search.getMeasuredHeight(),
                    x + search.getMeasuredWidth(), getMeasuredHeight(), w);
        }

        private void place(View child, int start, int top, int end, int bottom, int width) {
            if (getLayoutDirection() == View.LAYOUT_DIRECTION_RTL)
                child.layout(width - end, top, width - start, bottom);
            else child.layout(start, top, end, bottom);
        }
    }

    private View landingPage() {
        LinearLayout intro = new LinearLayout(this);
        intro.setOrientation(LinearLayout.VERTICAL);
        intro.setGravity(Gravity.CENTER);
        View logo = new WebIllustration();
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        intro.addView(logo, new LinearLayout.LayoutParams(dp(220), dp(130)));
        TextView title = new TextView(this);
        title.setText(R.string.browser_intro);
        title.setTextColor(palette.baseInk);
        title.setTextSize(24);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(8), 0, dp(8));
        intro.addView(title);
        TextView help = new TextView(this);
        help.setText(R.string.browser_empty);
        help.setTextColor(palette.baseMuted);
        help.setTextSize(15);
        help.setLineSpacing(dp(2), 1);
        help.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_BALANCED);
        help.setMaxWidth(dp(280));
        help.setGravity(Gravity.CENTER);
        intro.addView(help, new LinearLayout.LayoutParams(-2, -2));
        TextView privacy = new TextView(this);
        privacy.setText(R.string.browser_private);
        privacy.setTextColor(palette.baseMuted);
        privacy.setGravity(Gravity.CENTER);
        privacy.setTextSize(12);
        privacy.setMaxWidth(dp(288));
        privacy.setPadding(0, dp(16), 0, 0);
        intro.addView(privacy, new LinearLayout.LayoutParams(-2, -2));
        ScrollView scroll = new ScrollView(this) {
            @Override protected void onMeasure(int width, int height) {
                int room = MeasureSpec.getSize(height);
                boolean shortPage = room < dp(410);
                boolean wide = MeasureSpec.getSize(width) >= dp(560);
                boolean largeText = getResources().getConfiguration().fontScale >= 1.5f;
                logo.setVisibility(room < dp(largeText ? 560 : 315) ? GONE : VISIBLE);
                logo.getLayoutParams().height = dp(shortPage ? 89 : 130);
                privacy.setVisibility(room < dp(175) ? GONE : VISIBLE);
                // Reserve the action in the viewport, not at the end of the
                // document. Even a partially scrolled paragraph stays legible.
                boolean action = note != null && note.getVisibility() == VISIBLE;
                boolean beside = action && shortPage && wide;
                int clear = action && !beside ? Math.max(dp(76), dp(44) + note.getLineHeight()) : 0;
                setPadding(0, 0, 0, clear);
                int side = beside ? Math.max(dp(144), dp(22) + note.getCompoundPaddingLeft()
                        + note.getCompoundPaddingRight()
                        + (int) Math.ceil(note.getPaint().measureText(note.getText().toString()))) : dp(24);
                intro.setPaddingRelative(Math.min(side, dp(144)), shortPage ? 0 : dp(20), side, dp(8));
                super.onMeasure(width, height);
            }
        };
        scroll.setFillViewport(true);
        scroll.addView(intro, new ScrollView.LayoutParams(-1, -2));
        return scroll;
    }

    /** Draw at the device pixel density with the active FNS palette. These
     * paper layers and orbits are native artwork, never page-supplied pixels. */
    private final class WebIllustration extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        WebIllustration() { super(BrowserActivity.this); }
        private void paint(int color, int alpha, float stroke) {
            p.setColor(color);
            p.setAlpha(alpha);
            p.setStyle(stroke == 0 ? Paint.Style.FILL : Paint.Style.STROKE);
            p.setStrokeWidth(stroke);
            p.setStrokeCap(Paint.Cap.ROUND);
        }
        @Override protected void onDraw(Canvas c) {
            float scale = Math.min(getWidth() / 220f, getHeight() / 130f);
            c.translate(getWidth() / 2f, getHeight() / 2f);
            c.scale(scale, scale);
            c.translate(-110, -65);
            paint(palette.actionText, 18, 0);
            c.drawCircle(108, 65, 58, p);
            paint(palette.actionText, 92, 1);
            c.save();
            c.rotate(-14, 110, 65);
            c.drawOval(9, 38, 211, 92, p);
            c.restore();
            c.save();
            c.rotate(-9, 96, 59);
            paint(palette.panel, 255, 0);
            c.drawRoundRect(47, 21, 151, 105, 13, 13, p);
            paint(palette.panelMuted, 116, 1.5f);
            c.drawRoundRect(47, 21, 151, 105, 13, 13, p);
            c.drawLine(47, 37, 151, 37, p);
            for (int i = 0; i < 3; i++) {
                paint(i == 0 ? palette.panelFocus : palette.panelMuted, 255, 0);
                c.drawCircle(59 + 8 * i, 29, 2, p);
            }
            paint(palette.panelFocus, 245, 2);
            c.drawCircle(94, 70, 23, p);
            c.drawOval(83, 47, 105, 93, p);
            c.drawLine(71, 70, 117, 70, p);
            c.drawLine(74, 59, 114, 59, p);
            c.drawLine(74, 81, 114, 81, p);
            c.restore();
            c.save();
            c.rotate(10, 146, 83);
            paint(Color.BLACK, 45, 0);
            c.drawRoundRect(114, 54, 174, 123, 10, 10, p);
            paint(palette.accent, 255, 0);
            c.drawRoundRect(118, 49, 178, 118, 9, 9, p);
            paint(palette.onAccent, 215, 3.5f);
            c.drawLine(130, 64, 148, 64, p);
            paint(palette.onAccent, 125, 2.5f);
            c.drawLine(130, 77, 165, 77, p);
            c.drawLine(130, 86, 165, 86, p);
            c.drawLine(130, 95, 155, 95, p);
            c.restore();
            paint(palette.actionText, 255, 2.5f);
            c.drawLine(180, 17, 180, 29, p);
            c.drawLine(174, 23, 186, 23, p);
            paint(palette.actionText, 255, 0);
            c.drawCircle(29, 96, 4, p);
            c.drawCircle(37, 35, 2.5f, p);
            c.drawCircle(199, 61, 2.5f, p);
        }
    }

    private LinearLayout row() {
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
        return line;
    }

    private GradientDrawable round(int fill, int radius, int stroke) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        if (stroke != 0) shape.setStroke(dp(1), stroke);
        return shape;
    }

    private RippleDrawable tappable(int fill, int radius) {
        return tappable(fill, radius, 0);
    }

    private RippleDrawable tappable(int fill, int radius, int stroke) {
        int pulse = ((palette.lightSystemBars ? Color.BLACK : Color.WHITE) & 0x00ffffff) | 0x35000000;
        return new RippleDrawable(ColorStateList.valueOf(pulse), round(fill, radius, stroke),
                round(Color.WHITE, radius, 0));
    }

    private Button button(int id, String label, int labelResource, Runnable press) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setSingleLine(true);
        b.setHorizontallyScrolling(false);
        b.setTextSize(15);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return styleButton(b, id, labelResource, press);
    }

    private Button styleButton(Button b, int id, int labelResource, Runnable press) {
        b.setId(id);
        b.setBackgroundTintList(null);
        b.setStateListAnimator(null);
        b.setBackground(tappable(Color.TRANSPARENT, 14));
        b.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_enabled}, {}},
                new int[]{palette.panelInk, palette.panelDisabled}));
        b.setContentDescription(getString(labelResource));
        b.setMinimumWidth(0);
        b.setMinWidth(0);
        b.setPadding(dp(2), 0, dp(2), 0);
        b.setOnClickListener(v -> press.run());
        return b;
    }

    /** Original line icons; the text remains a separate accessible label. */
    private void labelIcon(TextView label, int id, int color) {
        Drawable glyph = new Drawable() {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            {
                p.setStyle(Paint.Style.STROKE);
                p.setColor(color);
                p.setStrokeWidth(1.9f);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeJoin(Paint.Join.ROUND);
            }
            @Override public void draw(Canvas c) {
                int saved = c.save();
                c.translate(getBounds().exactCenterX(), getBounds().exactCenterY());
                c.scale(getBounds().width()/24f, getBounds().height()/24f);
                if (id == R.id.browser_tab) {
                    c.drawCircle(0, 0, 9.5f, p);
                    c.drawOval(-4, -9.5f, 4, 9.5f, p);
                    c.drawLine(-9, 0, 9, 0, p);
                } else if (id == R.id.browser_workspace) {
                    c.drawRoundRect(-10, -9, 10, 9, 3, 3, p);
                    c.drawLine(-3, -9, -3, 9, p);
                    c.drawLine(1, -3, 6, -3, p);
                    c.drawLine(1, 1, 4, 1, p);
                } else if (id == R.id.browser_passwords) {
                    c.drawCircle(-4, -3, 5.5f, p);
                    c.drawLine(0, 1, 8, 9, p);
                    c.drawLine(5, 6, 8, 3, p);
                    c.drawLine(8, 9, 10, 7, p);
                } else {
                    c.drawRoundRect(-9, -10, 8, 10, 3, 3, p);
                    c.drawLine(-5, -5, 3, -5, p);
                    c.drawLine(-4, 2, 3, 2, p);
                    c.drawLine(-.5f, -1.5f, -.5f, 5.5f, p);
                }
                c.restoreToCount(saved);
            }
            @Override public void setAlpha(int alpha) { p.setAlpha(alpha); invalidateSelf(); }
            @Override public void setColorFilter(ColorFilter filter) { p.setColorFilter(filter); invalidateSelf(); }
            @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
        glyph.setBounds(0, 0, dp(20), dp(20));
        label.setCompoundDrawablePadding(dp(7));
        label.setCompoundDrawablesRelative(glyph, null, null, null);
    }

    /** Draw at the centre of each 48 dp target; don't rely on emoji fonts. */
    private Button iconButton(int id, int labelResource, Runnable press) {
        Button b = new Button(this) {
            private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                pen.setColor(getCurrentTextColor());
                pen.setStyle(Paint.Style.STROKE);
                pen.setStrokeCap(Paint.Cap.ROUND);
                pen.setStrokeWidth(2);
                int restore = canvas.save();
                canvas.translate(getWidth() / 2f, getHeight() / 2f);
                float unit = getResources().getDisplayMetrics().density;
                canvas.scale(unit, unit);
                if (id == R.id.browser_close) {
                    canvas.drawLine(-6, -6, 6, 6, pen);
                    canvas.drawLine(-6, 6, 6, -6, pen);
                } else if (id == R.id.browser_go) {
                    canvas.drawCircle(-1.5f, -1.5f, 7.5f, pen);
                    canvas.drawLine(4, 4, 9, 9, pen);
                } else if (id == R.id.browser_reload) {
                    canvas.drawArc(-8, -8, 8, 8, 25, 303, false, pen);
                    canvas.drawLine(1, -4, 8, -4, pen);
                    canvas.drawLine(8, -10, 8, -4, pen);
                } else {
                    if ((id == R.id.browser_forward) != (getLayoutDirection() == View.LAYOUT_DIRECTION_RTL))
                        canvas.scale(-1, 1);
                    canvas.drawLine(-4, 0, 4, -8, pen);
                    canvas.drawLine(-4, 0, 4, 8, pen);
                }
                canvas.restoreToCount(restore);
            }
        };
        return styleButton(b, id, labelResource, press);
    }

    private void installInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            if (Build.VERSION.SDK_INT < 35) {
                // In edge-to-edge mode our root paints the inset gutters.
                // Do not put dark icons over the Activity theme's dark bars.
                getWindow().setStatusBarColor(Color.TRANSPARENT);
                getWindow().setNavigationBarColor(Color.TRANSPARENT);
            }
            surface.setOnApplyWindowInsetsListener((view, inset) -> {
                Insets safe = inset.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
                boolean wasTyping = typing;
                typing = inset.isVisible(WindowInsets.Type.ime());
                if (view.getPaddingLeft() != safe.left || view.getPaddingTop() != safe.top
                        || view.getPaddingRight() != safe.right || view.getPaddingBottom() != safe.bottom)
                    view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                if (wasTyping != typing) view.requestLayout();
                return WindowInsets.CONSUMED;
            });
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (controller != null) controller.setSystemBarsAppearance(palette.lightSystemBars ? light : 0, light);
            surface.requestApplyInsets();
        } else {
            getWindow().setStatusBarColor(palette.base);
            getWindow().setNavigationBarColor(palette.base);
            int darkIcons = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor = getWindow().getDecorView();
            int flags = decor.getSystemUiVisibility() & ~darkIcons;
            decor.setSystemUiVisibility(palette.lightSystemBars ? flags | darkIcons : flags);
        }
    }

    @SuppressWarnings("deprecation") // Explicitly disable the legacy file settings, too.
    private void initWebView() {
        web = new WebView(this);
        web.setId(R.id.browser_content);
        web.setSaveFromParentEnabled(false); // Only transfer bounded navigation history below.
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
            handoffWorker.execute(() -> {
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

    private String currentVaultOrigin() {
        if (web == null || committedOrigin == null || pageFailed) return null;
        return committedOrigin.equals(BrowserPasswords.origin(web.getUrl())) ? committedOrigin : null;
    }

    private boolean sameVaultPage(String origin, long sequence) {
        return !isFinishing() && !isDestroyed() && sequence == navigationId && origin.equals(currentVaultOrigin());
    }

    private void vaultStatus(int message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private void passwords() {
        String origin = currentVaultOrigin();
        if (origin == null) {
            vaultStatus(R.string.browser_vault_open_site);
            return;
        }
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            vaultStatus(R.string.browser_vault_screen_lock);
            return;
        }
        long sequence = navigationId;
        String description = getString(R.string.browser_vault_local, origin);
        AlertDialog.Builder options = new AlertDialog.Builder(this).setTitle(R.string.browser_vault)
                .setMessage(description).setNegativeButton(android.R.string.cancel, null);
        if (!BrowserPasswords.has(getApplicationContext(), origin)) {
            options.setPositiveButton(R.string.browser_vault_save, (d, n) -> {
                if (sameVaultPage(origin, sequence)) editCredential(origin, sequence);
            }).show();
            return;
        }
        String[] actions = {getString(R.string.browser_vault_fill), getString(R.string.browser_vault_reveal),
                getString(R.string.browser_vault_replace), getString(R.string.browser_vault_delete)};
        options.setMessage(null).setTitle(description).setItems(actions, (d, n) -> {
            if (!sameVaultPage(origin, sequence)) return;
            if (n <= 1) {
                confirmVault(origin, sequence, () -> readCredential(origin, sequence, n == 0));
            } else if (n == 2) {
                editCredential(origin, sequence);
            } else {
                new AlertDialog.Builder(this).setTitle(R.string.browser_vault_delete)
                        .setMessage(origin).setNegativeButton(android.R.string.cancel, null)
                        .setPositiveButton(R.string.browser_vault_delete, (box, which) ->
                                confirmVault(origin, sequence, () -> deleteCredential(origin, sequence))).show();
            }
        }).show();
    }

    @SuppressWarnings("deprecation") // Works with device credentials from Android 9 and on.
    private void confirmVault(String origin, long sequence, Runnable onConfirmed) {
        if (!sameVaultPage(origin, sequence) || vaultAction != null) return;
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            vaultStatus(R.string.browser_vault_screen_lock);
            return;
        }
        try {
            Intent auth = keyguard.createConfirmDeviceCredentialIntent(getString(R.string.browser_vault), origin);
            if (auth == null) throw new IllegalStateException("Device credential unavailable");
            vaultOrigin = origin;
            vaultNavigationId = sequence;
            vaultAction = onConfirmed;
            startActivityForResult(auth, UNLOCK_VAULT);
        } catch (RuntimeException unavailable) {
            vaultAction = null;
            vaultOrigin = null;
            vaultStatus(R.string.browser_vault_failed);
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != UNLOCK_VAULT) return;
        Runnable action = vaultAction;
        String origin = vaultOrigin;
        vaultAction = null;
        vaultOrigin = null;
        if (resultCode == RESULT_OK && action != null && origin != null && sameVaultPage(origin, vaultNavigationId)) {
            action.run();
        }
    }

    private EditText credentialField(int hint, int inputType, int limit) {
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setHint(hint);
        field.setInputType(InputType.TYPE_CLASS_TEXT | inputType);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setFilters(new InputFilter[] { new InputFilter.LengthFilter(limit) });
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setSaveEnabled(false);
        return field;
    }

    private void editCredential(String origin, long sequence) {
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(18), 0, dp(18), 0);
        EditText login = credentialField(R.string.browser_vault_login, InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD,
                BrowserPasswords.MAX_LOGIN);
        EditText password = credentialField(R.string.browser_vault_password, InputType.TYPE_TEXT_VARIATION_PASSWORD,
                BrowserPasswords.MAX_PASSWORD);
        form.addView(login, new LinearLayout.LayoutParams(-1, -2));
        form.addView(password, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(R.string.browser_vault_save)
                .setMessage(origin).setView(form).setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.browser_quick_note_save, null).create();
        dialog.setOnDismissListener(d -> {
            login.setText("");
            password.setText("");
            if (secretDialog == dialog) secretDialog = null;
        });
        dialog.setOnShowListener(d -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String name = login.getText().toString(), secret = password.getText().toString();
            if (!BrowserPasswords.validField(name, BrowserPasswords.MAX_LOGIN)) {
                login.setError(getString(R.string.browser_vault_required));
                return;
            }
            if (!BrowserPasswords.validField(secret, BrowserPasswords.MAX_PASSWORD)) {
                password.setError(getString(R.string.browser_vault_required));
                return;
            }
            confirmVault(origin, sequence, () -> {
                if (!dialog.isShowing()) return;
                saveCredential(origin, sequence, new BrowserPasswords.Credential(name, secret), dialog);
            });
        }));
        login.requestFocus();
        displaySecret(dialog);
    }

    private void displaySecret(AlertDialog dialog) {
        dismissSecret();
        secretDialog = dialog;
        if (dialog.getWindow() != null) dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        if (dialog.getWindow() != null) dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    private void dismissSecret() {
        if (secretDialog != null) {
            secretDialog.dismiss();
            secretDialog = null;
        }
    }

    private void saveCredential(String origin, long sequence, BrowserPasswords.Credential pair, AlertDialog dialog) {
        Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        if (save == null) return;
        save.setEnabled(false);
        Context app = getApplicationContext();
        handoffWorker.execute(() -> {
            boolean saved;
            try { BrowserPasswords.save(app, origin, pair); saved = true; }
            catch (Exception unavailable) { saved = false; }
            final boolean done = saved;
            runOnUiThread(() -> {
                if (!browserForeground || !sameVaultPage(origin, sequence)) return;
                if (done) dialog.dismiss();
                else save.setEnabled(true);
                vaultStatus(done ? R.string.browser_vault_saved : R.string.browser_vault_failed);
            });
        });
    }

    private void deleteCredential(String origin, long sequence) {
        Context app = getApplicationContext();
        handoffWorker.execute(() -> {
            boolean removed;
            try { BrowserPasswords.remove(app, origin); removed = true; }
            catch (Exception unavailable) { removed = false; }
            final boolean done = removed;
            runOnUiThread(() -> {
                if (browserForeground && sameVaultPage(origin, sequence)) {
                    vaultStatus(done ? R.string.browser_vault_removed : R.string.browser_vault_failed);
                }
            });
        });
    }

    private void readCredential(String origin, long sequence, boolean fill) {
        Context app = getApplicationContext();
        handoffWorker.execute(() -> {
            BrowserPasswords.Credential record;
            try { record = BrowserPasswords.read(app, origin); }
            catch (Exception unavailable) { record = null; }
            final BrowserPasswords.Credential pair = record;
            runOnUiThread(() -> {
                if (!browserForeground || !sameVaultPage(origin, sequence)) return;
                if (pair == null) { vaultStatus(R.string.browser_vault_failed); return; }
                if (!fill) {
                    showCredential(origin, pair);
                    return;
                }
                // The trusted chrome has obtained explicit device auth for this origin.
                // The script rechecks the exact top-frame origin and field/form shape.
                String script = BrowserAutofill.script(origin, pair.login, pair.password);
                if (script == null) { vaultStatus(R.string.browser_vault_no_form); return; }
                web.evaluateJavascript(script, result -> {
                    if (browserForeground && sameVaultPage(origin, sequence)) {
                        vaultStatus("true".equals(result) ? R.string.browser_vault_filled : R.string.browser_vault_no_form);
                    }
                });
            });
        });
    }

    private void showCredential(String origin, BrowserPasswords.Credential pair) {
        TextView text = new TextView(this);
        text.setText(getString(R.string.browser_vault_pair, pair.login, pair.password));
        text.setPadding(dp(20), dp(12), dp(20), dp(12));
        text.setTextIsSelectable(false);
        text.setSaveEnabled(false);
        // Keep the stored secret out of the system clipboard (which may sync).
        ScrollView scroller = new ScrollView(this);
        scroller.addView(text);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(origin).setView(scroller)
                .setPositiveButton(android.R.string.ok, null).create();
        dialog.setOnDismissListener(d -> {
            text.setText("");
            if (secretDialog == dialog) secretDialog = null;
        });
        displaySecret(dialog);
    }

    private void quickNote() { quickNote(""); }

    private void quickNote(String initial) {
        if (isFinishing() || isDestroyed() || noteDialog != null && noteDialog.isShowing()) return;
        LinearLayout panel = new LinearLayout(this);
        panel.setPadding(dp(19), dp(6), dp(19), 0);
        EditText text = new EditText(this);
        text.setId(R.id.browser_quick_note_text);
        text.setHint(R.string.browser_quick_note_hint);
        text.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        text.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        text.setSaveEnabled(false);
        text.setGravity(Gravity.TOP | Gravity.START);
        text.setFilters(new InputFilter[] { new InputFilter.LengthFilter(BrowserNotes.MAX_CHARS) });
        text.setBackground(round(palette.panel, 14, palette.border));
        text.setTextColor(palette.panelInk);
        text.setHintTextColor(palette.panelMuted);
        text.setPadding(dp(13), dp(12), dp(13), dp(12));
        text.setTextSize(16);
        text.setMinLines(3);
        text.setMaxLines(6);
        text.setText(initial);
        text.setSelection(text.length());
        panel.addView(text, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog.Builder builder = palette.lightSystemBars
                ? new AlertDialog.Builder(this, android.R.style.Theme_Material_Light_Dialog_Alert)
                : new AlertDialog.Builder(this);
        AlertDialog dialog = builder.setTitle(R.string.browser_quick_note_title)
                .setMessage(R.string.browser_quick_note_description).setView(panel)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.browser_quick_note_save, null).create();
        noteDialog = dialog;
        dialog.setOnDismissListener(ignored -> { if (noteDialog == dialog) noteDialog = null; });
        dialog.setOnShowListener(ignored -> {
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Button cancel = dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
            cancel.setAllCaps(false);
            save.setAllCaps(false);
            cancel.setTextColor(palette.baseMuted);
            save.setTextColor(palette.actionText);
            save.setOnClickListener(v -> {
                String draft = text.getText().toString();
                if (!BrowserNotes.hasText(draft)) {
                    text.setError(getString(R.string.browser_quick_note_empty));
                    return;
                }
                save.setEnabled(false);
                cancel.setEnabled(false);
                text.setEnabled(false);
                dialog.setCancelable(false);
                Context app = getApplicationContext();
                handoffWorker.execute(() -> {
                    boolean staged = BrowserNotes.stage(app, draft);
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed() || !dialog.isShowing()) return;
                        if (staged) {
                            dialog.dismiss();
                            Toast.makeText(this, R.string.browser_quick_note_pending, Toast.LENGTH_LONG).show();
                        } else {
                            dialog.setCancelable(true);
                            text.setEnabled(true);
                            cancel.setEnabled(true);
                            save.setEnabled(true);
                            text.setError(getString(R.string.browser_quick_note_failed));
                        }
                    });
                });
            });
        });
        text.requestFocus();
        if (dialog.getWindow() != null) {
            dialog.getWindow().setBackgroundDrawable(new android.graphics.drawable.InsetDrawable(
                    round(palette.base, 20, palette.border), dp(12)));
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE
                    | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        dialog.show();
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
        beginNavigation();
        web.loadUrl(valid);
        updatePage(valid);
    }

    private void beginNavigation() {
        ++navigationId;
        pageFailed = false;
        committedOrigin = null;
        dismissSecret();
    }

    private void failPage(int message) {
        pageFailed = true;
        committedOrigin = null;
        dismissSecret();
        progress.setVisibility(View.INVISIBLE);
        security.setTextColor(palette.warning);
        security.setText(message);
    }

    private void updatePage(String url) {
        if (security == null) return;
        String valid = BrowserAddress.fromNavigation(url);
        back.setEnabled(web != null && web.canGoBack());
        forward.setEnabled(web != null && web.canGoForward());
        reload.setEnabled(valid != null);
        // History can be updated after a load error. Keep the warning
        // visible until a new page starts, but let back/retry work.
        if (pageFailed) return;
        if (valid == null) {
            security.setTextColor(palette.baseMuted);
            security.setText(R.string.browser_page_idle);
        } else {
            Uri site = Uri.parse(valid);
            security.setTextColor(palette.baseMuted);
            security.setText(getString(R.string.browser_https, site.getAuthority()));
            if (!address.hasFocus()) address.setText(valid);
        }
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
            if (w != web) return;
            beginNavigation();
            if (BrowserAddress.fromNavigation(url) == null) {
                w.stopLoading();
                failPage(R.string.browser_bad_address);
            } else updatePage(url);
        }

        @Override public void onPageCommitVisible(WebView w, String url) {
            if (w == web && !pageFailed) committedOrigin = BrowserPasswords.origin(url);
        }

        @Override public void onPageFinished(WebView w, String url) {
            if (w == web && !pageFailed) updatePage(url);
        }

        @Override public void doUpdateVisitedHistory(WebView w, String url, boolean refresh) {
            if (w == web) updatePage(url);
        }

        @Override public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError error) {
            if (w == web && request.isForMainFrame() && !pageFailed) failPage(R.string.browser_load_error);
        }

        @Override public void onReceivedSslError(WebView w, SslErrorHandler error, SslError detail) {
            error.cancel();
            if (w == web) failPage(R.string.browser_cert_error);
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
            if (view != web) return;
            progress.setVisibility(pageFailed || value >= 100 ? View.INVISIBLE : View.VISIBLE);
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
        else switchToWorkspace();
    }

    @Override public Object onRetainNonConfigurationInstance() {
        if (noteDialog == null || !noteDialog.isShowing()) return null;
        EditText text = noteDialog.findViewById(R.id.browser_quick_note_text);
        // A disabled editor is already being written. Do not duplicate it.
        return text != null && text.isEnabled() ? text.getText().toString() : null;
    }

    // Activity state travels through a limited, shared Binder buffer. Discard
    // oversized history rather than risk losing the workspace on backgrounding.
    static boolean fitsHistory(Bundle history) {
        android.os.Parcel parcel = android.os.Parcel.obtain();
        try {
            parcel.writeBundle(history);
            return !parcel.hasFileDescriptors() && parcel.dataSize() <= 160 * 1024;
        } finally {
            parcel.recycle();
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web == null) return;
        try {
            if (BrowserAddress.fromNavigation(web.getUrl()) == null) return;
            Bundle history = new Bundle();
            if (web.saveState(history) != null && fitsHistory(history)) {
                out.putBundle("browserHistory", history);
            }
        } catch (RuntimeException unavailable) {
            // A stopped provider must not prevent the Activity from pausing.
        }
    }

    @Override protected void onResume() {
        super.onResume();
        browserForeground = true;
        if (web != null) {
            if (profileConfigured) web.resumeTimers();
            web.onResume();
        }
    }

    @Override protected void onPause() {
        browserForeground = false;
        if (vaultAction == null) dismissSecret();
        if (web != null) {
            web.onPause();
            // pauseTimers is process-wide. Only ever do this in :browser,
            // where the offline editor and its autosave loop do not live.
            if (profileConfigured) web.pauseTimers();
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (noteDialog != null) { noteDialog.dismiss(); noteDialog = null; }
        vaultAction = null;
        vaultOrigin = null;
        dismissSecret();
        photoGeneration.incrementAndGet();
        handoffWorker.shutdown(); // let an explicitly submitted draft reach the private outbox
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
