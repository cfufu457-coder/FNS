package org.fnsvault.fns;

import android.graphics.Insets;
import android.graphics.Rect;
import android.os.Looper;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebView;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowWebView;
import static org.junit.Assert.*;

/** Deterministic host scheduling probes. No real device or user data involved. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, qualifiers="ru-rRU-w320dp-h640dp-mdpi")
public class WorkspaceLifecycleTest {
    private static void waitFor(String stage, BooleanSupplier predicate) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
        do {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20));
            if (predicate.getAsBoolean()) return;
            Thread.sleep(14);
        } while (System.nanoTime() < end);
        fail("Timed out: " + stage);
    }

    private static final class TestSession implements NativeSession {
        final CountDownLatch closing=new CountDownLatch(1);
        final CountDownLatch release=new CountDownLatch(1);
        final CountDownLatch submit=new CountDownLatch(1);
        final AtomicBoolean finished=new AtomicBoolean();
        final AtomicInteger received=new AtomicInteger();
        final AtomicBoolean polledAfterRequest=new AtomicBoolean();
        @Override public void consume(String raw) {
            received.incrementAndGet();
            await(submit);
        }
        @Override public String pollReply(){
            if (received.get()>0) polledAfterRequest.set(true);
            return null;
        }
        @Override public void completeExport(long id,String error,boolean saved){}
        @Override public void completeReminders(long id,String state){}
        @Override public void finish() {
            closing.countDown();
            await(release);
            finished.set(true);
        }
        private void await(CountDownLatch latch) {
            try { latch.await(4,TimeUnit.SECONDS); }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
        }
        void unblock() { submit.countDown(); release.countDown(); }
    }

    public static class Host extends MainActivity {
        final TestSession session=new TestSession();
        volatile TestSession previous;
        volatile boolean raced;
        @Override protected NativeSession openNative(File dir) throws IOException {
            if (previous != null && !previous.finished.get()) {
                raced=true;
                throw new IOException("Previous workspace is still busy");
            }
            return session;
        }
    }

    private static ViewGroup frame(Host host) {
        return (ViewGroup)((ViewGroup)host.findViewById(android.R.id.content)).getChildAt(0);
    }
    private static WebView loaded(Host host) throws Exception {
        waitFor("Start",()->frame(host).getChildAt(0) instanceof WebView);
        WebView w=(WebView)frame(host).getChildAt(0);
        Shadows.shadowOf(w).getWebViewClient().onPageStarted(w,MainActivity.APP_URL,null);
        return w;
    }

    @Test public void delayedReleaseCompletesBeforeNextNativeOpen() throws Exception {
        Host first;
        try (ActivityController<Host> one=Robolectric.buildActivity(Host.class).setup()) {
            first=one.get();
            loaded(first);
        }
        try (ActivityController<Host> two=Robolectric.buildActivity(Host.class)) {
            Host next=two.get();
            next.previous=first.session;
            next.session.unblock();
            try {
                assertTrue(first.session.closing.await(2,TimeUnit.SECONDS));
                two.setup();
                // Let an independent executor run, if the host incorrectly starts one.
                Thread.sleep(120);
                assertFalse("Opening while the old native lock is held",next.raced);
            } finally { first.session.unblock(); }
            loaded(next);
            assertTrue(first.session.finished.get());
        }
    }

    @Test public void congestionIsReportedAndQueueRecovers() throws Exception {
        try(ActivityController<Host> controller=Robolectric.buildActivity(Host.class).setup()) {
            Host a=controller.get();
            WebView web=loaded(a);
            Object bridge=Shadows.shadowOf(web).getJavascriptInterface("__fnsAndroid");
            Method method=bridge.getClass().getMethod("postMessage",String.class);
            int accepted=0, refused=0;
            try {
                for (int i=0;i<80;i++) {
                    Object result=method.invoke(bridge,"{\"id\":"+i+",\"cmd\":\"load\"}");
                    assertTrue("A full queue must be visible to JavaScript",result instanceof Boolean);
                    if (Boolean.TRUE.equals(result)) accepted++; else refused++;
                }
            } finally { a.session.unblock(); }
            assertTrue("Expected both admission and backpressure",accepted>=5 && refused>0);
            final int count=accepted;
            waitFor("Accepted messages",()->a.session.received.get()==count);
            assertEquals(Boolean.TRUE,method.invoke(bridge,"{\"id\":82,\"cmd\":\"load\"}"));
            waitFor("Retry",()->a.session.received.get()==count+1);
        }
    }

    @Test public void aStalledRendererCannotResetTheBackButtonDeadline() throws Exception {
        try(ActivityController<Host> controller=Robolectric.buildActivity(Host.class).setup()) {
            Host a=controller.get();
            a.session.unblock();
            WebView web=loaded(a);
            MainActivity.Endpoint bridge=(MainActivity.Endpoint) Shadows.shadowOf(web)
                    .getJavascriptInterface("__fnsAndroid");
            assertTrue(bridge.postMessage("{\"id\":1,\"cmd\":\"load\"}"));
            waitFor("Load",()->a.session.polledAfterRequest.get());
            a.onBackPressed();
            assertFalse(a.isFinishing());
            org.robolectric.shadows.ShadowSystemClock.advanceBy(Duration.ofSeconds(8));
            a.onBackPressed(); // not an invitation to dispatch another close
            assertFalse(a.isFinishing());
            org.robolectric.shadows.ShadowSystemClock.advanceBy(Duration.ofSeconds(8));
            a.onBackPressed();
            android.app.AlertDialog prompt=org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog();
            assertNotNull("Back after 15s must offer a safe choice despite a missing JS callback",prompt);
            assertTrue(prompt.isShowing());
            a.onBackPressed();
            assertSame(prompt,org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog());
            prompt.cancel();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            assertFalse("Cancel must not discard edits",a.isFinishing());
        }
    }

    @Test public void insetsAndImeResizeExactlyOnceAndReturn() throws Exception {
        try(ActivityController<Host> controller=Robolectric.buildActivity(Host.class).setup()) {
            Host a=controller.get();
            a.session.unblock();
            WebView web=loaded(a);
            ViewGroup content=frame(a);
            // Robolectric's WebView is a stub without a layout engine.
            // Check the actual FrameLayout's child area with the same params.
            View viewport = new View(a);
            content.addView(viewport, new android.widget.FrameLayout.LayoutParams(web.getLayoutParams()));
            for (int[] dim:new int[][]{{320,640,0},{320,640,312},{640,320,191},{640,320,0},{320,640,0}}) {
                WindowInsets insets=new WindowInsets.Builder()
                    .setInsets(WindowInsets.Type.statusBars(),Insets.of(0,22,0,0))
                    .setInsets(WindowInsets.Type.navigationBars(),Insets.of(0,0,0,17))
                    .setDisplayCutout(new DisplayCutout(Insets.of(13,0,15,0),
                            new Rect(0,10,13,44),null,new Rect(dim[0]-15,10,dim[0],44),null))
                    .setInsets(WindowInsets.Type.ime(),Insets.of(0,0,0,dim[2])).build();
                content.dispatchApplyWindowInsets(insets);
                content.measure(View.MeasureSpec.makeMeasureSpec(dim[0],View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(dim[1],View.MeasureSpec.EXACTLY));
                content.layout(0,0,dim[0],dim[1]);
                assertSame(web,content.getChildAt(0));
                assertEquals(13,viewport.getLeft());
                assertEquals(22,viewport.getTop());
                assertEquals(dim[0]-15,viewport.getRight());
                assertEquals(dim[1]-Math.max(17,dim[2]),viewport.getBottom());
            }
            controller.pause().resume();
            ShadowWebView shadow=Shadows.shadowOf(web);
            assertTrue(shadow.getLastEvaluatedJavascript().contains("browserNote"));
        }
    }
}
