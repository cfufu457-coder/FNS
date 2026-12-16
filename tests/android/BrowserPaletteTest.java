package org.fnsvault.fns;

import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.ColorDrawable;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import java.io.File;
import java.io.FileOutputStream;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowAlertDialog;
import org.robolectric.shadows.ShadowWebView;
import static org.junit.Assert.*;

/** Synthetic appearance only, never visits a real website or unlocks a vault. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, qualifiers="ru-rRU-w360dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class BrowserPaletteTest {
    private static final String BASE = "#f3ede1", PANEL = "#fffdf2", ACCENT = "#956245";

    public static class Workspace extends MainActivity {
        @Override protected NativeSession openNative(File dir) {
            // The production Rust path is unchanged. Synthesize its normal reply
            // so this fixture can run against the APK with no host JNI build.
            return new NativeSession() {
                private final AtomicReference<String> next = new AtomicReference<>();
                @Override public void consume(String raw) {
                    if (raw.contains("\"cmd\":\"openBrowser\"")) next.set("{\"kind\":\"openBrowser\"}");
                }
                @Override public String pollReply() { return next.getAndSet(null); }
                @Override public void completeExport(long id, String error, boolean saved) {}
                @Override public void completeReminders(long id, String state) {}
                @Override public void finish() {}
            };
        }
    }

    private static void waitFor(String label, BooleanSupplier predicate) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(7);
        do {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(15));
            if (predicate.getAsBoolean()) return;
            Thread.sleep(12);
        } while (System.nanoTime() < end);
        fail("Timeout: " + label);
    }

    private static WebView webview(View node) {
        if (node instanceof WebView) return (WebView) node;
        if (!(node instanceof ViewGroup)) return null;
        ViewGroup group = (ViewGroup) node;
        for (int i = 0; i < group.getChildCount(); ++i) {
            WebView inside = webview(group.getChildAt(i));
            if (inside != null) return inside;
        }
        return null;
    }

    private static void shot(View root, String file) throws Exception {
        String dir = System.getProperty("fns.renderDir");
        if (dir == null || root.getWidth() == 0 || root.getHeight() == 0) return;
        Bitmap frame = Bitmap.createBitmap(root.getWidth(), root.getHeight(), Bitmap.Config.ARGB_8888);
        root.draw(new Canvas(frame));
        try (FileOutputStream stream = new FileOutputStream(new File(dir, file))) {
            assertTrue(frame.compress(Bitmap.CompressFormat.PNG, 100, stream));
        }
        frame.recycle();
    }

    @Test public void paletteIsStrictlyOpaqueAndKeepsContrast() {
        for (String invalid : new String[]{null, "", "#abc", "#ff123456", "#１２３４５６",
                "https://example.org/", "rgb(0,0,0)", "#12345g", " #abc123",
                new String(new char[4096]).replace('\0','a')}) {
            assertSame(BrowserPalette.DEFAULT, BrowserPalette.parse(invalid, PANEL, ACCENT));
            assertSame(BrowserPalette.DEFAULT, BrowserPalette.parse(BASE, invalid, ACCENT));
            assertSame(BrowserPalette.DEFAULT, BrowserPalette.parse(BASE, PANEL, invalid));
        }

        for (String bg : new String[]{"#000000","#ffffff","#777777","#898989","#07005f","#d9243f"}) {
            for (String surface : new String[]{"#000000","#ffffff","#777777","#c9ecee"}) {
                BrowserPalette p = BrowserPalette.parse(bg, surface, bg);
                assertTrue(BrowserPalette.contrast(p.baseInk,p.base)>=4.5);
                assertTrue(BrowserPalette.contrast(p.baseMuted,p.base)>=4.5);
                assertTrue(BrowserPalette.contrast(p.warning,p.base)>=4.5);
                assertTrue(BrowserPalette.contrast(p.panelInk,p.panel)>=4.5);
                assertTrue(BrowserPalette.contrast(p.panelMuted,p.panel)>=4.5);
                assertTrue(BrowserPalette.contrast(p.panelFocus,p.panel)>=3.0);
                assertTrue(BrowserPalette.contrast(p.panelDisabled,p.panel)>=3.0);
                assertTrue(BrowserPalette.contrast(p.onAccent,p.accent)>=4.5);
                assertTrue(BrowserPalette.contrast(p.buttonInk,p.button)>=4.5);
                assertTrue(BrowserPalette.contrast(p.actionText,p.base)>=4.5);
                assertTrue(BrowserPalette.contrast(p.progress,p.base)>=3.0);
                Intent carrier=p.putOn(new Intent());
                assertNull(carrier.getData());
                assertNull(carrier.getClipData());
                assertEquals(3,carrier.getExtras().size());
                assertEquals(p.base,BrowserPalette.from(carrier).base);
            }
        }
        Intent invalid=new Intent();
        invalid.putExtra("org.fnsvault.fns.browser.appearance.BASE", "not a color");
        assertSame(BrowserPalette.DEFAULT, BrowserPalette.from(invalid));
        assertNull(BrowserPalette.DEFAULT.putOn(new Intent()).getExtras());
    }

    @Test public void nativeWorkspaceLaunchPassesColorsOnlyAndResets() throws Exception {
        try(ActivityController<Workspace> c=Robolectric.buildActivity(Workspace.class).setup()) {
            Workspace a=c.get();
            waitFor("workspace WebView",()->webview(a.getWindow().getDecorView())!=null);
            WebView w=webview(a.getWindow().getDecorView());
            ShadowWebView local=Shadows.shadowOf(w);
            local.getWebViewClient().onPageStarted(w,MainActivity.APP_URL,null);
            MainActivity.Endpoint ep=(MainActivity.Endpoint)local.getJavascriptInterface("__fnsAndroid");
            assertNotNull(ep);
            assertFalse(ep.setBrowserAppearance(BASE,PANEL,ACCENT)); // load guard
            ep.postMessage("{\"id\":1,\"cmd\":\"load\",\"data\":null}");
            waitFor("loaded workspace",()->ep.setBrowserAppearance(BASE,PANEL,ACCENT));
            ep.postMessage("{\"id\":2,\"cmd\":\"openBrowser\",\"data\":null}");
            AtomicReference<Intent> observed=new AtomicReference<>();
            waitFor("browser launch",()-> {
                observed.set(Shadows.shadowOf(a).getNextStartedActivity());
                return observed.get()!=null;
            });
            Intent launch=observed.get();
            assertEquals(BrowserActivity.class.getName(),launch.getComponent().getClassName());
            assertEquals(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_NO_ANIMATION,
                    launch.getFlags());
            assertNull(launch.getClipData());
            assertEquals(0xfff3ede1,BrowserPalette.from(launch).base);
            assertNull(launch.getData());
            assertEquals(3,launch.getExtras().size());

            assertFalse(ep.setBrowserAppearance("", "", ""));
            ep.postMessage("{\"id\":3,\"cmd\":\"openBrowser\",\"data\":null}");
            waitFor("browser launch with default theme",()-> {
                observed.set(Shadows.shadowOf(a).getNextStartedActivity());
                return observed.get()!=null;
            });
            assertNull(observed.get().getExtras());
            assertSame(BrowserPalette.DEFAULT,BrowserPalette.from(observed.get()));
            local.getWebViewClient().onPageStarted(w,"https://outside.invalid/",null);
            assertFalse(ep.setBrowserAppearance(BASE,PANEL,ACCENT)); // trust guard
        }
    }

    @Test public void nativeBrowserUsesPaletteWithoutPassingItToPage() throws Exception {
        BrowserPalette p=BrowserPalette.parse(BASE,PANEL,ACCENT);
        Intent intent=p.putOn(new Intent());
        try(ActivityController<BrowserMobileTest.Browser> c=
                Robolectric.buildActivity(BrowserMobileTest.Browser.class,intent).setup()) {
            BrowserActivity a=c.get();
            View root=((ViewGroup)a.findViewById(android.R.id.content)).getChildAt(0);
            root.measure(View.MeasureSpec.makeMeasureSpec(360,View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(800,View.MeasureSpec.EXACTLY));
            root.layout(0,0,360,800);
            assertEquals(p.base,((ColorDrawable)root.getBackground()).getColor());
            EditText input=a.findViewById(R.id.browser_address);
            Button note=a.findViewById(R.id.browser_quick_note);
            assertEquals(p.panelInk,input.getCurrentTextColor());
            assertEquals(p.onAccent,note.getCurrentTextColor());
            shot(root,"browser-theme-light.png");
            WebView web=a.findViewById(R.id.browser_content);
            ShadowWebView page=Shadows.shadowOf(web);
            assertNull(page.getJavascriptInterface("__fnsAndroid"));
            assertNull(page.getLastEvaluatedJavascript());
            input.setText("https://example.org/my-login");
            a.findViewById(R.id.browser_go).performClick();
            assertEquals("https://example.org/my-login",page.getLastLoadedUrl());
            assertNull(page.getLastEvaluatedJavascript());

            note.performClick();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            AlertDialog dialog=ShadowAlertDialog.getLatestAlertDialog();
            assertTrue(dialog.isShowing());
            EditText draft=dialog.findViewById(R.id.browser_quick_note_text);
            assertEquals(p.panelInk,draft.getCurrentTextColor());
            assertEquals(p.actionText,dialog.getButton(AlertDialog.BUTTON_POSITIVE).getCurrentTextColor());
            shot(dialog.getWindow().getDecorView(),"browser-theme-light-note.png");
        }
    }
}
