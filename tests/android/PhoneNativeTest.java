package org.fnsvault.fns;
import android.graphics.Insets;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.webkit.WebView;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, qualifiers="w360dp-h800dp-mdpi")
public class PhoneNativeTest {
    static View root(BrowserMobileTest.Browser a) {
        return ((ViewGroup)a.findViewById(android.R.id.content)).getChildAt(0);
    }
    static void layout(View r, int width, int height) {
        r.measure(View.MeasureSpec.makeMeasureSpec(width,View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height,View.MeasureSpec.EXACTLY));
        r.layout(0,0,width,height);
    }
    @Test public void insetsSwitchCompactModeEvenOnTallViewport() {
        try(ActivityController<BrowserMobileTest.Browser> c=Robolectric.buildActivity(BrowserMobileTest.Browser.class).setup()){
            BrowserMobileTest.Browser a=c.get();
            View r=root(a);
            WindowInsets bars=new WindowInsets.Builder().setInsets(WindowInsets.Type.systemBars(),Insets.of(10,25,48,20))
                    .setVisible(WindowInsets.Type.systemBars(),true).build();
            WindowInsets keyboard=new WindowInsets.Builder(bars).setInsets(WindowInsets.Type.ime(),Insets.of(30,0,0,205))
                    .setVisible(WindowInsets.Type.ime(),true).build();
            r.dispatchApplyWindowInsets(keyboard);
            layout(r,430,850);
            assertEquals(30,r.getPaddingLeft());
            assertEquals(25,r.getPaddingTop());
            assertEquals(48,r.getPaddingRight());
            assertEquals(205,r.getPaddingBottom());
            assertFalse(a.findViewById(R.id.browser_quick_note).isShown());
            assertFalse(a.findViewById(R.id.browser_tab).isShown());
            assertTrue(a.findViewById(R.id.browser_address).isShown());
            r.dispatchApplyWindowInsets(bars);
            layout(r,430,850);
            assertEquals(20,r.getPaddingBottom());
            assertTrue(a.findViewById(R.id.browser_quick_note).isShown());
            assertTrue(a.findViewById(R.id.browser_tab).isShown());
        }
    }
    @Test public void rtlMirrorsTabTargetsAndGoNavigatesAsUsual() {
        try(ActivityController<BrowserMobileTest.Browser> c=Robolectric.buildActivity(BrowserMobileTest.Browser.class).setup()){
            BrowserMobileTest.Browser a=c.get();
            View r=root(a);
            r.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
            layout(r,360,760);
            assertTrue(a.findViewById(R.id.browser_workspace).getLeft()>a.findViewById(R.id.browser_close).getLeft());
            EditText field=a.findViewById(R.id.browser_address);
            field.requestFocus();
            field.setText("https://example.org/");
            field.onEditorAction(EditorInfo.IME_ACTION_GO);
            WebView web=a.findViewById(R.id.browser_content);
            assertEquals("https://example.org/",web.getUrl());
        }
    }
}
