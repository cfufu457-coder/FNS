package org.fnsvault.fns;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.AtomicFile;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.channels.FileLock;

/** Private, single-use handoff between FNS and its browser process.
 * Websites never receive this cache/file path or any app data. */
final class BrowserPhoto {
    static final String JPEG_URI = "data:image/jpeg;base64,";
    static final int MAX_CANVAS_CHARS = 2048 * 1024;
    private static final int MAX_HANDOFF_BYTES = 350 * 1024;
    private static final long EXPIRES_MS = 10 * 60 * 1000;
    private static final String HANDOFF = "browser-photo.jpg";
    private static final String LOCK = "browser-photo.lock";

    private BrowserPhoto() {}

    static boolean stage(Context context, String canvas) {
        if (canvas == null || !canvas.startsWith(JPEG_URI) || canvas.length() > MAX_CANVAS_CHARS) return false;
        Bitmap image = null;
        Bitmap scaled = null;
        try {
            byte[] raw = Base64.decode(canvas.substring(JPEG_URI.length()), Base64.DEFAULT);
            if (!jpeg(raw) || raw.length > 1536 * 1024) return false;
            BitmapFactory.Options probe = new BitmapFactory.Options();
            probe.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(raw, 0, raw.length, probe);
            if (!"image/jpeg".equals(probe.outMimeType) || probe.outWidth < 1 || probe.outHeight < 1 ||
                probe.outWidth > 1600 || probe.outHeight > 1600) return false;
            image = BitmapFactory.decodeByteArray(raw, 0, raw.length);
            if (image == null) return false;
            byte[] clean = encode(image, 82);
            if (clean == null) return false;
            if (clean.length > MAX_HANDOFF_BYTES) clean = encode(image, 66);
            if (clean == null) return false;
            if (clean.length > MAX_HANDOFF_BYTES) {
                scaled = Bitmap.createScaledBitmap(image, Math.max(1, image.getWidth()/2),
                        Math.max(1, image.getHeight()/2), true);
                clean = encode(scaled, 73);
            }
            if (clean == null || clean.length > MAX_HANDOFF_BYTES || !jpeg(clean)) return false;
            File dir = context.getCacheDir();
            try (RandomAccessFile lock = new RandomAccessFile(new File(dir, LOCK),"rw");
                 FileLock held = lock.getChannel().lock()) {
                AtomicFile target = new AtomicFile(new File(dir, HANDOFF));
                FileOutputStream out = target.startWrite();
                try {
                    out.write(clean);
                    target.finishWrite(out);
                    return true;
                } catch (IOException e) {
                    target.failWrite(out);
                    return false;
                }
            }
        } catch (IOException | RuntimeException | OutOfMemoryError invalid) {
            return false;
        } finally {
            if (scaled != null && scaled != image) scaled.recycle();
            if (image != null) image.recycle();
        }
    }

    private static boolean jpeg(byte[] bytes) {
        return bytes.length > 16 && (bytes[0] & 255) == 255 && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255;
    }

    private static byte[] encode(Bitmap input, int quality) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(64 * 1024);
        return input.compress(Bitmap.CompressFormat.JPEG, quality, out) ? out.toByteArray() : null;
    }

    static String take(Context context) {
        File dir = context.getCacheDir(), path = new File(dir, HANDOFF);
        try (RandomAccessFile lock = new RandomAccessFile(new File(dir, LOCK),"rw");
             FileLock held = lock.getChannel().lock()) {
            AtomicFile target = new AtomicFile(path);
            long age = System.currentTimeMillis() - path.lastModified();
            if (!path.isFile() || path.length() < 1 || path.length() > MAX_HANDOFF_BYTES ||
                age < 0 || age > EXPIRES_MS) {
                target.delete();
                return null;
            }
            try {
                byte[] bytes = target.readFully();
                return bytes.length <= MAX_HANDOFF_BYTES && jpeg(bytes) ?
                        JPEG_URI + Base64.encodeToString(bytes, Base64.NO_WRAP) : null;
            } finally { target.delete(); }
        } catch (IOException | RuntimeException unavailable) {
            return null;
        }
    }
}
