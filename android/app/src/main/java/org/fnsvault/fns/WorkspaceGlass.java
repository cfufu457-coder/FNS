package org.fnsvault.fns;

import android.app.Activity;
import android.app.WallpaperManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.function.Consumer;

/**
 * An optional wallpaper under the offline workspace. This is a regular
 * fullscreen Activity, not a translucent Activity, floating overlay or
 * screen capture. The system draws its own wallpaper; FNS never reads it.
 * The isolated network browser always keeps its opaque window.
 */
final class WorkspaceGlass extends FrameLayout {
    static final class State {
        final boolean supported, enabled, blur;
        State(boolean supported, boolean enabled, boolean blur) {
            this.supported = supported;
            this.enabled = enabled;
            this.blur = blur;
        }
    }

    private final Activity host;
    private final int solid;
    private final Runnable changed;
    private final Paint bar = new Paint();
    private State state = new State(false, false, false);
    private boolean wanted, observing;
    private int intensity, savedFormat;
    private final Consumer<Boolean> blurChanged = allowed -> {
        if (observing && wanted && state.blur != Boolean.TRUE.equals(allowed)) refresh();
    };

    WorkspaceGlass(Activity activity, int color, Runnable listener) {
        super(activity);
        host = activity;
        solid = color;
        changed = listener;
        bar.setColor(0x70000000);
        setBackgroundColor(solid);
    }

    private boolean supported() {
        // Older versions forward *all* touches, including drawing strokes,
        // to potentially third-party live wallpaper. Do not opt into that.
        if (Build.VERSION.SDK_INT < 34 || host.isInMultiWindowMode()
                || host.isInPictureInPictureMode()) return false;
        WallpaperManager wallpaper = host.getSystemService(WallpaperManager.class);
        return wallpaper != null && wallpaper.isWallpaperSupported();
    }

    State setGlass(boolean enable, int blurDp) {
        wanted = enable;
        intensity = Math.min(32, Math.max(0, blurDp));
        return update();
    }

    void refresh() {
        if (!wanted || host.isFinishing() || host.isDestroyed()) return;
        State before = state;
        update();
        if (before.supported != state.supported || before.enabled != state.enabled
                || before.blur != state.blur) changed.run();
    }

    private State update() {
        boolean available = false, blur = false;
        try {
            available = supported();
            if (available) {
                try { blur = host.getWindowManager().isCrossWindowBlurEnabled(); }
                catch (RuntimeException | LinkageError unavailable) { /* wallpaper without blur */ }
            }
            if (available && wanted) {
                int radius = blur ? Math.min(128,
                        Math.round(intensity * getResources().getDisplayMetrics().density)) : 0;
                show(radius);
            } else if (state.enabled) hide();
        } catch (RuntimeException | LinkageError unavailable) {
            // OEMs may deny window effects. Never leave a transparent
            // surface with a missing wallpaper or forward input to it.
            available = blur = false;
            hide();
        }
        state = new State(available, available && wanted, blur);
        watch(state.enabled);
        return state;
    }

    private void show(int radius) {
        Window window = host.getWindow();
        WindowManager.LayoutParams p = new WindowManager.LayoutParams();
        p.copyFrom(window.getAttributes());
        if (!state.enabled) savedFormat = p.format;
        // Set the privacy option and SHOW_WALLPAPER in one transaction,
        // before any single frame becomes transparent.
        p.setWallpaperTouchEventsEnabled(false);
        p.flags |= WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER;
        p.setBlurBehindRadius(radius);
        if (radius > 0) p.flags |= WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
        else p.flags &= ~WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
        window.setAttributes(p);
        if (!state.enabled) {
            window.setFormat(PixelFormat.TRANSLUCENT);
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            workspaceColor(Color.TRANSPARENT);
        }
    }

    private void hide() {
        workspaceColor(solid);
        if (Build.VERSION.SDK_INT < 34) return;
        Window window = host.getWindow();
        try {
            window.setBackgroundDrawable(new ColorDrawable(solid));
            WindowManager.LayoutParams p = new WindowManager.LayoutParams();
            p.copyFrom(window.getAttributes());
            p.flags &= ~(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER
                    | WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
            p.setBlurBehindRadius(0);
            window.setAttributes(p);
            window.setFormat(savedFormat);
        } catch (RuntimeException | LinkageError unavailable) { /* workspace stays opaque */ }
    }

    private void workspaceColor(int color) {
        setBackgroundColor(color);
        if (getChildCount() != 0 && getChildAt(0) instanceof WebView) getChildAt(0).setBackgroundColor(color);
    }

    private void watch(boolean active) {
        if (Build.VERSION.SDK_INT < 34 || active == observing) return;
        observing = active;
        try {
            if (active) host.getWindowManager().addCrossWindowBlurEnabledListener(blurChanged);
            else host.getWindowManager().removeCrossWindowBlurEnabledListener(blurChanged);
        } catch (RuntimeException | LinkageError unsupported) {
            observing = false; // onResume still refreshes capabilities
        }
    }

    void close() {
        wanted = false;
        watch(false);
    }

    @Override protected void dispatchDraw(Canvas canvas) {
        super.dispatchDraw(canvas);
        if (!state.enabled) return;
        // Keep system icons readable on light wallpapers. Never tint
        // the board itself; its opacity and colours belong to the editor.
        int top = getPaddingTop(), bottom = Math.max(top, getHeight() - getPaddingBottom());
        canvas.drawRect(0, 0, getWidth(), top, bar);
        canvas.drawRect(0, bottom, getWidth(), getHeight(), bar);
        canvas.drawRect(0, top, getPaddingLeft(), bottom, bar);
        canvas.drawRect(getWidth() - getPaddingRight(), top, getWidth(), bottom, bar);
    }
}
