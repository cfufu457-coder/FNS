package org.fnsvault.fns;

import android.app.AlertDialog;
import android.app.WallpaperManager;
import android.content.Intent;
import android.os.Build;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlertDialog;
import org.robolectric.shadows.ShadowWebView;
import static org.junit.Assert.*;

/** One SDK per JVM. This is intentionally a real JNI session on the host. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk={24,28,33,34,35})
public class AndroidCompatibilityTest {
    private static void waitFor(String stage, BooleanSupplier predicate) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
        do {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(15));
            if (predicate.getAsBoolean()) return;
            Thread.sleep(12);
        } while (System.nanoTime() < end);
        fail("Timed out: " + stage + " (API " + Build.VERSION.SDK_INT + ")");
    }

    private static View first(MainActivity host) {
        ViewGroup frame=(ViewGroup)((ViewGroup)host.findViewById(android.R.id.content)).getChildAt(0);
        return frame.getChildAt(0);
    }

    private static Object send(ShadowWebView web,int id,String cmd,Object data) throws Exception {
        MainActivity.Endpoint bridge=(MainActivity.Endpoint)web.getJavascriptInterface("__fnsAndroid");
        JSONObject command=new JSONObject().put("id",id).put("cmd",cmd);
        if(data!=null) command.put("data",data);
        assertTrue("Accepted "+cmd,bridge.postMessage(command.toString()));
        String marker="__fnsReply?.("+id+",true,JSON.parse(";
        waitFor("Reply "+cmd,()->web.getLastEvaluatedJavascript()!=null
                && web.getLastEvaluatedJavascript().contains(marker));
        String script=web.getLastEvaluatedJavascript();
        String response=(String)new JSONTokener(script.substring(script.indexOf(marker)+marker.length())).nextValue();
        return new JSONTokener(response).nextValue();
    }

    @Test public void actualHostSwitchesBetweenNativeAndInAppGlass() throws Exception {
        try(ActivityController<MainActivity> controller=Robolectric.buildActivity(MainActivity.class).setup()){
            MainActivity host=controller.get();
            waitFor("Host",()->first(host) instanceof WebView);
            WebView web=(WebView)first(host);
            ShadowWebView shadow=Shadows.shadowOf(web);
            shadow.getWebViewClient().onPageStarted(web,MainActivity.APP_URL,null);
            send(shadow,1,"load",null);
            assertTrue(web.getSettings().getBlockNetworkLoads());
            WallpaperManager manager=host.getSystemService(WallpaperManager.class);
            Shadows.shadowOf(manager).setIsWallpaperSupported(true);
            int flag=WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER;
            boolean expectWallpaper=Build.VERSION.SDK_INT>=34;
            JSONObject set=new JSONObject().put("blur",16);
            for (int i=0;i<6;i++) {
                boolean enabled=i%2==0;
                JSONObject response=(JSONObject)send(shadow,2+i,"glass",set.put("enabled",enabled));
                assertEquals(expectWallpaper,response.getBoolean("supported"));
                assertEquals(expectWallpaper && enabled,response.getBoolean("enabled"));
                WindowManager.LayoutParams attrs=host.getWindow().getAttributes();
                assertEquals(expectWallpaper && enabled ? flag : 0,attrs.flags & flag);
                if (expectWallpaper && enabled) assertFalse(attrs.areWallpaperTouchEventsEnabled());
                assertSame(web,first(host));
            }
            controller.pause().resume();
            send(shadow,9,"openBrowser",null);
            Intent opened=Shadows.shadowOf(host).getNextStartedActivity();
            if (Build.VERSION.SDK_INT>=28) {
                assertNotNull(opened);
                assertEquals(BrowserActivity.class.getName(),opened.getComponent().getClassName());
                assertNull(opened.getData());
            } else {
                assertNull(opened);
                AlertDialog fallback=ShadowAlertDialog.getLatestAlertDialog();
                assertTrue(fallback.isShowing());
                fallback.dismiss();
            }
            System.out.println("FNS API"+Build.VERSION.SDK_INT+" JVM: JNI launch, glass x6, browser route PASS");
        }
    }

    public static class Browser extends BrowserActivity {
        @Override protected boolean configureProfile() { return Build.VERSION.SDK_INT>=28; }
    }

    @Test @Config(sdk={28,33,34,35}) public void browserStaysOpaqueAndIndependent() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser host=controller.get();
            WebView web=host.findViewById(R.id.browser_content);
            assertNotNull(web);
            assertEquals(0,host.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            assertNull(Shadows.shadowOf(web).getJavascriptInterface("__fnsAndroid"));
            assertFalse(web.getSettings().getAllowContentAccess());
            controller.pause().resume();
            assertSame(web,host.findViewById(R.id.browser_content));
        }
    }
}
