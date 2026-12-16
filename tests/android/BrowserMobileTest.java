package org.fnsvault.fns;

import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowAlertDialog;
import org.robolectric.shadows.ShadowToast;
import org.robolectric.shadows.ShadowWebView;
import static org.junit.Assert.*;

/** Exercises Android chrome and its WebView boundary, not a live site. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, qualifiers="ru-rRU-w360dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class BrowserMobileTest {
    public static class Browser extends BrowserActivity {
        // JVM test process cannot be Android's private :browser process.
        @Override protected boolean configureProfile() { return true; }
    }

    private static View layout(Browser activity, int width, int height) {
        View root=((ViewGroup)activity.findViewById(android.R.id.content)).getChildAt(0);
        root.measure(View.MeasureSpec.makeMeasureSpec(width,View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height,View.MeasureSpec.EXACTLY));
        root.layout(0,0,width,height);
        return root;
    }

    private static void shot(View root, String path) throws Exception {
        String dir = System.getProperty("fns.renderDir");
        if (dir == null) return;
        Bitmap frame = Bitmap.createBitmap(root.getWidth(),root.getHeight(),Bitmap.Config.ARGB_8888);
        root.draw(new Canvas(frame));
        try(FileOutputStream file = new FileOutputStream(new File(dir,path + ".png"))) {
            assertTrue(frame.compress(Bitmap.CompressFormat.PNG,100,file));
        }
        frame.recycle();
    }

    @Test public void historyDoesNotClearLoadErrors() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            layout(a,360,800);
            WebView web=a.findViewById(R.id.browser_content);
            android.webkit.WebViewClient client=Shadows.shadowOf(web).getWebViewClient();
            String url="https://example.org/";
            web.loadUrl(url);
            client.onPageStarted(web,url,null);
            client.onReceivedError(web, new android.webkit.WebResourceRequest(){
                @Override public android.net.Uri getUrl(){return android.net.Uri.parse(url);}
                @Override public boolean isForMainFrame(){return true;}
                @Override public boolean isRedirect(){return false;}
                @Override public boolean hasGesture(){return false;}
                @Override public String getMethod(){return "GET";}
                @Override public java.util.Map<String,String> getRequestHeaders(){
                    return java.util.Collections.emptyMap();
                }
            }, null);
            TextView status=a.findViewById(R.id.browser_security);
            assertEquals(a.getString(R.string.browser_load_error),status.getText());
            client.doUpdateVisitedHistory(web,url,false);
            client.onPageFinished(web,url);
            assertEquals("History callback must not restore a positive identity after a failed load",
                    a.getString(R.string.browser_load_error),status.getText());
            client.onPageStarted(web,url,null);
            client.onPageCommitVisible(web,url);
            assertTrue(status.getText().toString().contains("example.org"));
        }
    }

    @Test public void queuedQuickNoteDialogIsUniqueAndReleasedWithItsHost() {
        AlertDialog first;
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            layout(a,320,480);
            View note = a.findViewById(R.id.browser_quick_note);
            note.performClick();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            first=ShadowAlertDialog.getLatestAlertDialog();
            ((EditText)first.findViewById(R.id.browser_quick_note_text)).setText("Черновик");
            note.performClick();
            assertSame("Do not stack two drafts on rapid taps",first,ShadowAlertDialog.getLatestAlertDialog());
        }
        assertFalse("Destroy must close the dialog",first.isShowing());
    }

    @Test public void systemStateExcludesUnsubmittedQueriesAndOversizedHistory() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser host=controller.get();
            assertFalse(host.findViewById(R.id.browser_address).isSaveEnabled());
            assertFalse(host.findViewById(R.id.browser_content).isSaveFromParentEnabled());
            android.os.Bundle history=new android.os.Bundle();
            history.putByteArray("navigation",new byte[16*1024]);
            assertTrue(BrowserActivity.fitsHistory(history));
            history.putByteArray("navigation",new byte[170*1024]);
            assertFalse(BrowserActivity.fitsHistory(history));
        }
    }

    @Test public void anUnsubmittedQuickDraftSurvivesActivityRecreationInMemory() throws Exception {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser before=controller.get();
            layout(before,320,480);
            before.findViewById(R.id.browser_quick_note).performClick();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            AlertDialog editor=ShadowAlertDialog.getLatestAlertDialog();
            EditText input=editor.findViewById(R.id.browser_quick_note_text);
            input.setText("Незаконченная мысль");
            assertFalse(input.isSaveEnabled());
            controller.recreate();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            AlertDialog restored=ShadowAlertDialog.getLatestAlertDialog();
            assertFalse(editor.isShowing());
            assertTrue(restored.isShowing());
            EditText next=restored.findViewById(R.id.browser_quick_note_text);
            assertEquals("Незаконченная мысль",next.getText().toString());
            assertEquals("[]",BrowserNotes.read(controller.get()));
        }
    }

    private static android.widget.ScrollView landing(View root) {
        if (root instanceof android.widget.ScrollView) return (android.widget.ScrollView)root;
        if (root instanceof WebView || !(root instanceof ViewGroup)) return null;
        ViewGroup group=(ViewGroup)root;
        for(int i=0;i<group.getChildCount();i++) {
            android.widget.ScrollView match=landing(group.getChildAt(i));
            if (match!=null) return match;
        }
        return null;
    }

    @Test public void bottomControlsRemainUsableInNarrowSplitScreen() throws Exception {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            for(int width:new int[]{240,260,280,300,320,360,320,280}) {
                View root=layout(a,width,600);
                shot(root,"split-"+width);
                for(int id:new int[]{R.id.browser_workspace,R.id.browser_close,R.id.browser_go,
                        R.id.browser_back,R.id.browser_forward,R.id.browser_reload,R.id.browser_passwords}) {
                    View v=a.findViewById(id);
                    assertTrue(v.getContentDescription()+" at "+width+" dp only "+v.getWidth(),
                            v.getWidth()>=48 && v.getHeight()>=48);
                    assertTrue(v.isShown());
                }
            }
        }
    }

    @Test public void extraLargeSystemFontFitsTwiceAfterRotation() throws Exception {
        org.robolectric.RuntimeEnvironment.setQualifiers("en-rUS-w320dp-h640dp-mdpi");
        org.robolectric.RuntimeEnvironment.setFontScale(2f);
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            for(int[] size:new int[][]{{320,640},{640,320},{320,640}}) {
                View root=layout(a,size[0],size[1]);
                shot(root,"browser-xl-"+size[0]);
                if (size[0]==320) {
                    android.widget.ScrollView scroll=landing(root);
                    assertNotNull(scroll);
                    View note=a.findViewById(R.id.browser_quick_note);
                    assertTrue("Landing text should not hide behind the floating action",
                            scroll.getBottom()-scroll.getPaddingBottom()<=note.getTop());
                }
                for(int id:new int[]{R.id.browser_workspace,R.id.browser_tab,R.id.browser_passwords}) {
                    TextView label=a.findViewById(id);
                    if (!label.isShown()) continue;
                    int available=label.getWidth()-label.getCompoundPaddingLeft()-label.getCompoundPaddingRight();
                    assertTrue(label.getText()+" clipped at 2x",
                            label.getPaint().measureText(label.getText().toString())<=available+1);
                }
            }
        } finally { org.robolectric.RuntimeEnvironment.setFontScale(1.0f); }
    }

    @Test public void fitsSmallAndTallPhones() throws Exception {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            for(int[] size : new int[][]{{320,560},{360,800},{430,932},{700,350},{768,1024}}) {
                View root=layout(a,size[0],size[1]);
                for(int id:new int[]{R.id.browser_workspace,R.id.browser_close,R.id.browser_go,R.id.browser_back,
                        R.id.browser_forward,R.id.browser_reload,R.id.browser_passwords,R.id.browser_quick_note}) {
                    View v=a.findViewById(id);
                    assertTrue(v.getContentDescription()+" width "+v.getWidth(),v.getWidth()>=48);
                    assertTrue(v.getContentDescription()+" height "+v.getHeight(),v.getHeight()>=48);
                    int[] xy=new int[2];
                    v.getLocationInWindow(xy);
                    int[] start=new int[2];
                    root.getLocationInWindow(start);
                    int x=xy[0]-start[0], y=xy[1]-start[1];
                    assertTrue(v.getContentDescription()+" x="+x,x>=0 && x+v.getWidth()<=size[0]);
                    assertTrue(v.getContentDescription()+" y="+y,y>=0 && y+v.getHeight()<=size[1]);
                    assertTrue(v.getContentDescription().length()>0);
                    assertTrue(v.isShown());
                }
                shot(root,"browser-"+size[0]);
            }
        }
    }

    @Test public void largeSystemFontAndEnglishFit() throws Exception {
        org.robolectric.RuntimeEnvironment.setQualifiers("en-rUS-w320dp-h640dp-mdpi");
        org.robolectric.RuntimeEnvironment.setFontScale(1.5f);
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            View root=layout(a,320,640);
            assertTrue(a.findViewById(R.id.browser_quick_note).isShown());
            assertTrue(a.findViewById(R.id.browser_security).isShown());
            assertTrue(a.findViewById(R.id.browser_passwords).getWidth()>=96);
            for(int id:new int[]{R.id.browser_workspace,R.id.browser_tab,R.id.browser_passwords}) {
                TextView label=a.findViewById(id);
                int available=label.getWidth()-label.getCompoundPaddingLeft()-label.getCompoundPaddingRight();
                assertTrue(label.getText()+" clipped at 1.5x",
                        label.getPaint().measureText(label.getText().toString())<=available+1);
            }
            EditText input=a.findViewById(R.id.browser_address);
            int room=input.getWidth()-input.getCompoundPaddingLeft()-input.getCompoundPaddingRight();
            assertTrue(input.getPaint().measureText(input.getHint().toString())<=room);
            shot(root,"browser-english-large");
        } finally {
            org.robolectric.RuntimeEnvironment.setFontScale(1.0f);
        }
    }

    @Test public void keyboardReleasesHeightAndControlsRecover() throws Exception {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            layout(a,320,560);
            assertTrue(a.findViewById(R.id.browser_tab).isShown());
            View compact=layout(a,320,225);
            assertFalse(a.findViewById(R.id.browser_tab).isShown());
            assertFalse(a.findViewById(R.id.browser_quick_note).isShown());
            assertFalse(a.findViewById(R.id.browser_passwords).isShown());
            assertTrue(a.findViewById(R.id.browser_workspace).getWidth()>=48);
            shot(compact,"browser-narrow-ime");
            layout(a,640,176);
            assertTrue(a.findViewById(R.id.browser_address).isShown());
            assertTrue(a.findViewById(R.id.browser_security).isShown());
            assertTrue(a.findViewById(R.id.browser_close).isShown());
            assertFalse(a.findViewById(R.id.browser_quick_note).isShown());
            assertFalse(a.findViewById(R.id.browser_passwords).isShown());
            layout(a,640,360);
            assertTrue(a.findViewById(R.id.browser_quick_note).isShown());
            assertTrue(a.findViewById(R.id.browser_passwords).isShown());
            layout(a,320,560);
            assertTrue(a.findViewById(R.id.browser_tab).isShown());
            assertEquals(a.getString(R.string.browser_workspace),
                    ((TextView)a.findViewById(R.id.browser_workspace)).getText().toString());
        }
    }

    private static void sameTaskWorkspace(Intent intent) {
        assertNotNull(intent);
        assertEquals(MainActivity.class.getName(),intent.getComponent().getClassName());
        assertEquals(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_NO_ANIMATION,
                intent.getFlags());
        assertNull(intent.getExtras());
        assertNull(intent.getData());
        assertNull(intent.getClipData());
    }

    @Test public void tabSwitchRetainsTheSamePageButCloseDiscardsTheTab() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            layout(a,360,800);
            EditText field=a.findViewById(R.id.browser_address);
            field.setText("https://example.org:8443/path?private=yes");
            a.findViewById(R.id.browser_go).performClick();
            WebView web=a.findViewById(R.id.browser_content);
            ShadowWebView page=Shadows.shadowOf(web);
            String url=page.getLastLoadedUrl();
            assertTrue(((TextView)a.findViewById(R.id.browser_security)).getText()
                    .toString().contains("example.org:8443"));
            int history=web.copyBackForwardList().getSize();
            a.findViewById(R.id.browser_workspace).performClick();
            sameTaskWorkspace(Shadows.shadowOf(a).getNextStartedActivity());
            assertFalse(a.isFinishing());

            BrowserPalette p=BrowserPalette.parse("#f3ede1","#fffdf2","#956245");
            controller.pause().newIntent(p.putOn(BrowserActivity.tab(a,BrowserActivity.class))).resume();
            layout(a,360,800);
            assertSame(web,a.findViewById(R.id.browser_content));
            assertTrue(web.isShown());
            assertNull(page.getJavascriptInterface("__fnsAndroid"));
            assertNull(page.getLastEvaluatedJavascript());
            assertEquals(url,page.getLastLoadedUrl());
            assertEquals(history,web.copyBackForwardList().getSize());
            field=a.findViewById(R.id.browser_address);
            assertEquals(url,field.getText().toString());
            assertEquals(p.panelInk,field.getCurrentTextColor());
            a.findViewById(R.id.browser_close).performClick();
            assertTrue(a.isFinishing());
            assertNull(Shadows.shadowOf(a).getNextStartedActivity());
        }
    }

    @Test public void systemBackNavigatesBeforeReturningToTheBoard() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            WebView web=a.findViewById(R.id.browser_content);
            ShadowWebView page=Shadows.shadowOf(web);
            page.pushEntryToHistory("https://example.org/");
            page.pushEntryToHistory("https://example.org/next");
            a.onBackPressed();
            assertEquals(1,page.getGoBackInvocations());
            assertNull(Shadows.shadowOf(a).getNextStartedActivity());
            a.onBackPressed();
            sameTaskWorkspace(Shadows.shadowOf(a).getNextStartedActivity());
            assertFalse(a.isFinishing());
        }
    }

    @Test public void submitOnlyNoBridgeAndNeverFillUntilTrusted() {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            WebView web=a.findViewById(R.id.browser_content);
            ShadowWebView tab=Shadows.shadowOf(web);
            assertNull(tab.getJavascriptInterface("__fnsAndroid"));
            assertFalse(web.getSettings().getAllowContentAccess());
            assertFalse(web.getSettings().getAllowFileAccess());
            EditText input=a.findViewById(R.id.browser_address);
            input.setText("заметки с телефона");
            assertNull(tab.getLastLoadedUrl());
            a.findViewById(R.id.browser_go).performClick();
            String url=tab.getLastLoadedUrl();
            assertEquals(BrowserAddress.fromInput("заметки с телефона"),url);
            assertTrue(((TextView)a.findViewById(R.id.browser_security)).getText().toString().contains("duckduckgo.com"));
            a.findViewById(R.id.browser_passwords).performClick();
            assertEquals(a.getString(R.string.browser_vault_open_site),ShadowToast.getTextOfLatestToast());
            tab.getWebViewClient().onPageStarted(web,url,null);
            tab.getWebViewClient().onPageCommitVisible(web,url);
            Shadows.shadowOf(a.getSystemService(KeyguardManager.class)).setIsDeviceSecure(false);
            a.findViewById(R.id.browser_passwords).performClick();
            assertEquals(a.getString(R.string.browser_vault_screen_lock),ShadowToast.getTextOfLatestToast());
            assertNull(tab.getLastEvaluatedJavascript());
            input.setText("http://insecure.invalid");
            a.findViewById(R.id.browser_go).performClick();
            assertEquals(url,tab.getLastLoadedUrl());
            assertNotNull(input.getError());
        }
    }

    @Test public void noteOverSitePreservesPageAndQueuesOnlyTypedText() throws Exception {
        try(ActivityController<Browser> controller=Robolectric.buildActivity(Browser.class).setup()) {
            Browser a=controller.get();
            EditText input=a.findViewById(R.id.browser_address);
            input.setText("example.org/path?private=yes");
            a.findViewById(R.id.browser_go).performClick();
            WebView web=a.findViewById(R.id.browser_content);
            ShadowWebView tab=Shadows.shadowOf(web);
            String url=tab.getLastLoadedUrl();
            a.findViewById(R.id.browser_quick_note).performClick();
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            AlertDialog dialog=ShadowAlertDialog.getLatestAlertDialog();
            assertTrue(dialog.isShowing());
            EditText field=dialog.findViewById(R.id.browser_quick_note_text);
            Button save=dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            View prompt=dialog.getWindow().getDecorView();
            if (prompt.getWidth()>0 && prompt.getHeight()>0) shot(prompt,"quick-note");
            save.performClick();
            assertNotNull(field.getError());
            field.setText("Идея для главы");
            save.performClick();
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(6);
            while(dialog.isShowing() && System.nanoTime()<until) {
                Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(15));
                Thread.sleep(12);
            }
            assertFalse(dialog.isShowing());
            assertEquals(url,tab.getLastLoadedUrl());
            assertEquals(View.VISIBLE,web.getVisibility());
            JSONArray notes=new JSONArray(BrowserNotes.read(a));
            assertEquals(1,notes.length());
            assertEquals("Идея для главы",notes.getJSONObject(0).getString("text"));
            assertFalse(notes.toString().contains("example.org"));
            assertFalse(a.isFinishing());
        }
    }
}
