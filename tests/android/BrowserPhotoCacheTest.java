package org.fnsvault.fns;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.File;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import static org.junit.Assert.*;

/** Real JPEG encode/decode via Robolectric's API35 native graphics runtime. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, manifest=Config.NONE)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class BrowserPhotoCacheTest {
    private static String picture() {
        Bitmap b = Bitmap.createBitmap(64, 32, Bitmap.Config.ARGB_8888);
        b.eraseColor(Color.rgb(130, 75, 190));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try {
            assertTrue(b.compress(Bitmap.CompressFormat.JPEG, 82, bytes));
            return BrowserPhoto.JPEG_URI + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        } finally { b.recycle(); }
    }

    @Test public void decodesReencodesAndTransfersARealJpegOnlyOnce() {
        Context context = RuntimeEnvironment.getApplication();
        assertNull(BrowserPhoto.take(context));
        assertFalse(BrowserPhoto.stage(context, "data:text/html;base64,PGgxPkZOUzwvaDE+"));
        assertTrue(BrowserPhoto.stage(context, picture()));
        String staged = BrowserPhoto.take(context);
        assertNotNull(staged);
        assertTrue(staged.startsWith(BrowserPhoto.JPEG_URI));
        byte[] jpeg = Base64.decode(staged.substring(BrowserPhoto.JPEG_URI.length()), Base64.DEFAULT);
        assertEquals(255, jpeg[0] & 255);
        assertEquals(216, jpeg[1] & 255);
        assertNull(BrowserPhoto.take(context));
    }

    @Test public void expiredImageIsNotReadableAndIsDeleted() {
        Context context = RuntimeEnvironment.getApplication();
        assertTrue(BrowserPhoto.stage(context, picture()));
        File cache = new File(context.getCacheDir(), "browser-photo.jpg");
        assertTrue(cache.setLastModified(System.currentTimeMillis() - 11 * 60 * 1000));
        assertNull(BrowserPhoto.take(context));
        assertFalse(cache.exists());
    }
}
