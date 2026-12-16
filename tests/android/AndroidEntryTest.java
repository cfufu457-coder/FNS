package org.fnsvault.fns;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.WallpaperManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowActivity;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowWebView;
import static org.junit.Assert.*;

/**
 * API 35 JVM integration smoke. Activity/shadowed WebView use the release source
 * and merged resources. Actual JNI/Rust via Linux target, never an emulator.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35)
public class AndroidEntryTest {
    private static void waitFor(String label, BooleanSupplier predicate) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
        do {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20));
            if (predicate.getAsBoolean()) return;
            Thread.sleep(14);
        } while (System.nanoTime() < end);
        fail("Timed out: " + label);
    }

    private static WebView webview(View node) {
        if (node instanceof WebView) return (WebView) node;
        if (!(node instanceof ViewGroup)) return null;
        ViewGroup group = (ViewGroup) node;
        for (int i = 0; i < group.getChildCount(); ++i) {
            WebView found = webview(group.getChildAt(i));
            if (found != null) return found;
        }
        return null;
    }

    private static void packet(ShadowWebView web, long id, String cmd, Object data) throws Exception {
        Object js = web.getJavascriptInterface("__fnsAndroid");
        assertNotNull("JNI bridge is available to bundled origin", js);
        Method method = js.getClass().getDeclaredMethod("postMessage",String.class);
        assertTrue(method.isAnnotationPresent(JavascriptInterface.class));
        method.setAccessible(true);
        JSONObject request = new JSONObject().put("id",id).put("cmd",cmd);
        if (data != null) request.put("data",data);
        method.invoke(js,request.toString());
    }

    private static String reply(ShadowWebView web, long id, boolean ok) throws Exception {
        String prefix = "__fnsReply?.(" + id + "," + ok + ",";
        waitFor("JS reply " + id + " (last: " + web.getLastEvaluatedJavascript() + ")", () -> {
            String actual = web.getLastEvaluatedJavascript();
            return actual != null && actual.contains(prefix);
        });
        return web.getLastEvaluatedJavascript();
    }

    private static JSONObject objectReply(ShadowWebView web, long id) throws Exception {
        String script=reply(web,id,true);
        String marker="JSON.parse(";
        int at=script.indexOf(marker);
        assertTrue(script,at>=0);
        Object value=new org.json.JSONTokener(script.substring(at+marker.length())).nextValue();
        return new JSONObject((String)value);
    }

    private static JSONObject board() throws Exception {
        return new JSONObject().put("id","proof_board").put("name","Закрытая тетрадь")
                .put("notes",new JSONArray().put(new JSONObject().put("id","n1")
                    .put("html","<b>Новый день</b>").put("x",7920).put("y",8110)))
                .put("links",new JSONArray());
    }

    private static WebResourceRequest request(String url) {
        return new WebResourceRequest() {
            @Override public Uri getUrl(){ return Uri.parse(url); }
            @Override public boolean isForMainFrame(){ return true; }
            @Override public boolean isRedirect(){ return false; }
            @Override public boolean hasGesture(){ return false; }
            @Override public String getMethod(){ return "GET"; }
            @Override public Map<String,String> getRequestHeaders(){ return Collections.emptyMap(); }
        };
    }

    private static ShadowActivity.IntentForResult action(Activity a,String what) throws Exception {
        AtomicReference<ShadowActivity.IntentForResult> found=new AtomicReference<>();
        waitFor(what, () -> {
            ShadowActivity.IntentForResult result = Shadows.shadowOf(a).getNextStartedActivityForResult();
            if (result != null) found.set(result);
            return found.get() != null;
        });
        assertEquals(what, found.get().intent.getAction());
        return found.get();
    }

    @Test public void actualLaunchSaveSafAndAlarm() throws Exception {
        Context app=RuntimeEnvironment.getApplication();
        assertEquals(System.getenv().getOrDefault("FNS_TEST_PACKAGE", "org.fnsvault.fns"), app.getPackageName());
        Intent resolve=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setPackage(app.getPackageName());
        assertEquals(MainActivity.class.getName(),app.getPackageManager()
                .resolveActivity(resolve,0).activityInfo.name);
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        try(ActivityController<MainActivity> controller=Robolectric.buildActivity(MainActivity.class).setup()){
            MainActivity a=controller.get();
            waitFor("View startup",()->webview(a.getWindow().getDecorView())!=null);
            WebView w=webview(a.getWindow().getDecorView());
            assertNotNull("launcher shows WebView", w);
            ShadowWebView web=Shadows.shadowOf(w);
            assertTrue(w.getSettings().getJavaScriptEnabled());
            assertEquals(MainActivity.APP_URL, web.getLastLoadedUrl());
            assertFalse(w.getSettings().getAllowUniversalAccessFromFileURLs());
            assertFalse(w.getSettings().getAllowFileAccessFromFileURLs());
            assertFalse(w.getSettings().getAllowFileAccess());
            assertTrue(w.getSettings().getBlockNetworkLoads());
            assertEquals(403,web.getWebViewClient().shouldInterceptRequest(w,
                      request("https://fns.invalid/")).getStatusCode());
            assertEquals(200,web.getWebViewClient().shouldInterceptRequest(w,
                      request(MainActivity.APP_URL)).getStatusCode());
            web.getWebViewClient().onPageStarted(w,MainActivity.APP_URL,null);

            JSONObject bd=board();
            JSONObject workspace=new JSONObject().put("boards",new JSONArray().put(bd))
                .put("boardLinks",new JSONArray()).put("settings",new JSONObject().put("lang","ru"));
            packet(web,1,"load",null);
            reply(web,1,true);

            WallpaperManager wallpaper=a.getSystemService(WallpaperManager.class);
            Shadows.shadowOf(wallpaper).setIsWallpaperSupported(true);
            int show=WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER;
            int blur=WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
            assertEquals(0, a.getWindow().getAttributes().flags & show);
            JSONObject glass=new JSONObject().put("enabled",true).put("blur",0);
            packet(web,91,"glass",glass);
            JSONObject result=objectReply(web,91);
            assertTrue(result.toString(),result.getBoolean("enabled"));
            WindowManager.LayoutParams attributes=a.getWindow().getAttributes();
            assertEquals(show,attributes.flags & show);
            assertFalse(attributes.areWallpaperTouchEventsEnabled());
            assertEquals(0,attributes.flags & blur);
            assertEquals(android.graphics.PixelFormat.TRANSLUCENT,attributes.format);
            packet(web,92,"glass",glass.put("blur",33));
            reply(web,92,false);
            assertEquals(show,a.getWindow().getAttributes().flags & show);
            packet(web,93,"glass",glass.put("blur",16).put("enabled",false));
            assertFalse(objectReply(web,93).getBoolean("enabled"));
            assertEquals(0,a.getWindow().getAttributes().flags & (show | blur));
            Shadows.shadowOf(wallpaper).setIsWallpaperSupported(false);
            packet(web,94,"glass",glass.put("enabled",true));
            assertFalse(objectReply(web,94).getBoolean("supported"));
            assertEquals(0,a.getWindow().getAttributes().flags & (show | blur));
            packet(web,95,"glass",glass.put("enabled",false));
            reply(web,95,true);
            assertSame(w,webview(a.getWindow().getDecorView()));
            assertTrue(w.getSettings().getBlockNetworkLoads());

            packet(web,2,"save",workspace);
            reply(web,2,true);
            packet(web,3,"load",null);
            assertTrue(reply(web,3,true).contains("Закрытая тетрадь"));

            WebChromeClient chrome=web.getWebChromeClient();
            assertNotNull(chrome);
            AtomicReference<Uri[]> selection=new AtomicReference<>(new Uri[0]);
            assertTrue(chrome.onShowFileChooser(w,selection::set,new WebChromeClient.FileChooserParams(){
                @Override public int getMode(){ return MODE_OPEN; }
                @Override public String[] getAcceptTypes(){ return new String[]{"application/json"}; }
                @Override public boolean isCaptureEnabled(){ return false; }
                @Override public CharSequence getTitle(){ return "Выбор файла"; }
                @Override public String getFilenameHint(){ return null; }
                @Override public Intent createIntent(){ return new Intent(Intent.ACTION_OPEN_DOCUMENT); }
            }));
            ShadowActivity.IntentForResult opened=action(a,Intent.ACTION_OPEN_DOCUMENT);
            assertTrue(opened.intent.hasCategory(Intent.CATEGORY_OPENABLE));
            a.onActivityResult(opened.requestCode,Activity.RESULT_CANCELED,null);
            assertNull(selection.get());

            JSONObject content=new JSONObject().put("app","FNS").put("board",bd);
            JSONObject out=new JSONObject().put("name","Отчёт").put("content",content);
            packet(web,4,"export",out);
            ShadowActivity.IntentForResult export=action(a,Intent.ACTION_CREATE_DOCUMENT);
            assertTrue(export.intent.hasCategory(Intent.CATEGORY_OPENABLE));
            assertEquals("application/json",export.intent.getType());
            assertEquals("Отчёт.fns.json",export.intent.getStringExtra(Intent.EXTRA_TITLE));
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            Uri uri=Uri.parse("content://fns.test/documents/report.json");
            Shadows.shadowOf(a.getContentResolver()).registerOutputStream(uri,bytes);
            a.onActivityResult(export.requestCode,Activity.RESULT_OK,
                    new Intent().setData(uri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
            reply(web,4,true);
            JSONObject read=new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
            assertEquals("Закрытая тетрадь",read.getJSONObject("board").getString("name"));

            // A second export cancelled in the picker must leave storage intact.
            packet(web,5,"export",out);
            export=action(a,Intent.ACTION_CREATE_DOCUMENT);
            a.onActivityResult(export.requestCode,Activity.RESULT_CANCELED,null);
            assertTrue(reply(web,5,true).contains("false"));

            long due=System.currentTimeMillis()+TimeUnit.MINUTES.toMillis(10);
            long later=due+TimeUnit.MINUTES.toMillis(15);
            JSONArray alarms=new JSONArray().put(new JSONObject().put("id","qalarm").put("dueAt",due))
                .put(new JSONObject().put("id","later").put("dueAt",later));
            ShadowAlarmManager.setCanScheduleExactAlarms(false);
            AlarmManager alarm=a.getSystemService(AlarmManager.class);
            NotificationManager notifications=a.getSystemService(NotificationManager.class);
            ShadowAlarmManager schedule=Shadows.shadowOf(alarm);
            Shadows.shadowOf(notifications).setNotificationsEnabled(true);
            packet(web,6,"syncReminders",alarms);
            reply(web,6,true);
            assertEquals(1,schedule.getScheduledAlarms().size());
            ShadowAlarmManager.ScheduledAlarm queued=schedule.peekNextScheduledAlarm();
            assertEquals(due,queued.getTriggerAtMs());
            assertTrue(queued.isAllowWhileIdle());
            assertEquals(AlarmManager.RTC_WAKEUP,queued.getType());

            // Simulate process-independent alarm recovery by clearing the OS
            // queue but retaining persisted app state and delivering boot.
            alarm.cancel(queued.operation);
            assertTrue(schedule.getScheduledAlarms().isEmpty());
            new ReminderReceiver().onReceive(a,new Intent(Intent.ACTION_BOOT_COMPLETED));
            waitFor("boot restore",()->!schedule.getScheduledAlarms().isEmpty());
            assertEquals(due,schedule.peekNextScheduledAlarm().getTriggerAtMs());

            // Due notifications carry neither note contents nor file names.
            // Supply a past-due persisted fixture: wall clock is not controlled by
            // Robolectric's Looper clock here. This checks delivery and re-arming
            // without treating the simulator as a real elapsed-time alarm test.
            JSONArray dueFixture=new JSONArray().put(new JSONObject().put("id","qalarm")
                .put("dueAt",System.currentTimeMillis()-1000L))
                .put(new JSONObject().put("id","later").put("dueAt",later));
            assertTrue(a.getSharedPreferences("fns_alarms_v1", Context.MODE_PRIVATE).edit()
                .putString("snapshot",dueFixture.toString()).commit());
            new ReminderReceiver().onReceive(a,new Intent(ReminderReceiver.ACTION_FIRE));
            assertEquals(1,Shadows.shadowOf(notifications).size());
            assertEquals(later,schedule.peekNextScheduledAlarm().getTriggerAtMs());

            packet(web,7,"syncReminders",new JSONArray());
            reply(web,7,true);
            assertTrue(schedule.getScheduledAlarms().isEmpty());
            Shadows.shadowOf(RuntimeEnvironment.getApplication()).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
            packet(web,8,"syncReminders",new JSONArray().put(new JSONObject().put("id","denied").put("dueAt",later)));
            waitFor("permission request",()->Shadows.shadowOf(a).getLastRequestedPermission()!=null);
            a.onRequestPermissionsResult(MainActivity.NOTIFICATION_PERMISSION,
                new String[]{Manifest.permission.POST_NOTIFICATIONS},new int[]{PackageManager.PERMISSION_DENIED});
            assertTrue(reply(web,8,true).contains("false"));
            assertTrue(schedule.getScheduledAlarms().isEmpty());

            System.out.println("FNS API35 JVM: launcher, local-only WebView, Rust JNI save/read, SAF cancel/write, alarm reboot/delivery/cancel/denial PASS");
        }
    }
}
