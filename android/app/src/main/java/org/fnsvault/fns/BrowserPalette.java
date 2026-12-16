package org.fnsvault.fns;

import android.content.Intent;
import android.graphics.Color;

/** Opaque palette for native browser controls only. Never sent to a WebView. */
final class BrowserPalette {
    private static final String BASE = "org.fnsvault.fns.browser.appearance.BASE";
    private static final String PANEL = "org.fnsvault.fns.browser.appearance.PANEL";
    private static final String ACCENT = "org.fnsvault.fns.browser.appearance.ACCENT";

    static final BrowserPalette DEFAULT = new BrowserPalette();

    final int base, panel, button, border;
    final int baseInk, panelInk, buttonInk, baseMuted, panelMuted, panelDisabled, warning;
    final int accent, onAccent, actionText, panelFocus, progress;
    final boolean lightSystemBars;

    private BrowserPalette() {
        base = 0xff16181e;
        panel = 0xff232732;
        button = 0xff303543;
        border = 0xff373d4a;
        baseInk = panelInk = buttonInk = 0xfff5f6f9;
        baseMuted = panelMuted = 0xffadb6ca;
        panelDisabled = 0xff858fa5;
        warning = 0xffffb389;
        accent = actionText = panelFocus = progress = 0xffffd27e;
        onAccent = 0xff282011;
        lightSystemBars = false;
    }

    private BrowserPalette(int base, int panel, int accent) {
        this.base = base;
        this.panel = panel;
        this.accent = accent;
        baseInk = ink(base);
        panelInk = ink(panel);
        lightSystemBars = baseInk == Color.BLACK;
        button = mix(panel, panelInk, .13);
        buttonInk = ink(button);
        border = readable(mix(panel, panelInk, .36), panel, 3.0);
        baseMuted = readable(mix(base, baseInk, .72), base, 4.5);
        panelMuted = readable(mix(panel, panelInk, .72), panel, 4.5);
        panelDisabled = readable(mix(panel, panelInk, .44), panel, 3.0);
        warning = readable(lightSystemBars ? 0xff992c06 : 0xffffb389, base, 4.5);
        onAccent = ink(accent);
        actionText = readable(accent, base, 4.5);
        panelFocus = readable(accent, panel, 3.0);
        progress = readable(accent, base, 3.0);
    }

    /** Reject arbitrary CSS values, text, URL-like input, and oversized input. */
    static BrowserPalette parse(String background, String surface, String highlight) {
        int base = rgb(background), panel = rgb(surface), accent = rgb(highlight);
        if (!opaque(base) || !opaque(panel) || !opaque(accent)) return DEFAULT;
        return new BrowserPalette(base, panel, accent);
    }

    private static int rgb(String value) {
        if (value == null || value.length() != 7 || value.charAt(0) != '#') return 0;
        int n = 0;
        for (int i = 1; i < 7; ++i) {
            char c = value.charAt(i);
            int digit = c >= '0' && c <= '9' ? c - '0'
                    : c >= 'a' && c <= 'f' ? c - 'a' + 10
                    : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
            if (digit < 0) return 0;
            n = (n << 4) + digit;
        }
        return 0xff000000 | n;
    }

    private static boolean opaque(int color) { return (color >>> 24) == 255; }

    Intent putOn(Intent intent) {
        if (this != DEFAULT) {
            intent.putExtra(BASE, base);
            intent.putExtra(PANEL, panel);
            intent.putExtra(ACCENT, accent);
        }
        return intent;
    }

    static BrowserPalette from(Intent intent) {
        if (intent == null) return DEFAULT;
        try {
            int base = intent.getIntExtra(BASE, 0), panel = intent.getIntExtra(PANEL, 0);
            int accent = intent.getIntExtra(ACCENT, 0);
            if (!opaque(base) || !opaque(panel) || !opaque(accent)) return DEFAULT;
            return new BrowserPalette(base, panel, accent);
        } catch (RuntimeException invalid) {
            return DEFAULT;
        }
    }

    int accentBorder(int background) {
        return this == DEFAULT || contrast(accent, background) >= 3.0 ? 0 : ink(accent);
    }

    private static int ink(int color) {
        return contrast(Color.BLACK, color) >= contrast(Color.WHITE, color)
                ? Color.BLACK : Color.WHITE;
    }

    private static int readable(int desired, int background, double ratio) {
        if (contrast(desired, background) >= ratio) return desired;
        int solid = ink(background);
        // Keep as much of the chosen tint as possible while making the result readable.
        for (int i = 1; i < 16; ++i) {
            int t = mix(desired, solid, i / 16.0);
            if (contrast(t, background) >= ratio) return t;
        }
        return solid;
    }

    private static int mix(int a, int b, double by) {
        return Color.rgb((int)Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * by),
                (int)Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * by),
                (int)Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * by));
    }

    private static double luminance(int color) {
        return .2126 * linear(Color.red(color)) + .7152 * linear(Color.green(color))
                + .0722 * linear(Color.blue(color));
    }

    private static double linear(int component) {
        double channel = component / 255.0;
        return channel <= .04045 ? channel / 12.92 : Math.pow((channel + .055) / 1.055, 2.4);
    }

    static double contrast(int a, int b) {
        double first = luminance(a), second = luminance(b);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
    }
}
