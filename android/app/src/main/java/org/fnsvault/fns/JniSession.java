package org.fnsvault.fns;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

interface NativeSession {
    void consume(String raw);
    String pollReply();
    void completeExport(long id, String error, boolean saved);
    void completeReminders(long id, String state);
    default void completeSpeech(long id, boolean spoken) {}
    default void completeBrowserPhoto(long id, String data) {}
    default void completeGlass(long id, boolean supported, boolean enabled, boolean blur) {}
    void finish();
}

/** One native session on a private executor; never run fsync on the UI thread. */
final class JniSession implements NativeSession {
    static { System.loadLibrary("fns_native"); }
    private long handle;

    JniSession(File root) throws IOException {
        handle = nativeOpen(bytes(root.getAbsolutePath()));
        if (handle == 0) throw new IOException("Хранилище FNS недоступно");
    }

    private static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    @Override public void consume(String raw) {
        if (handle != 0) nativeReceive(handle, bytes(raw));
    }
    @Override public String pollReply() {
        if (handle == 0) return null;
        byte[] response = nativePoll(handle);
        return response == null ? null : new String(response, StandardCharsets.UTF_8);
    }
    @Override public void completeExport(long id, String error, boolean saved) {
        if (handle != 0) nativeCompleteExport(handle, id, bytes(error == null ? "" : error), saved);
    }
    @Override public void completeReminders(long id, String state) {
        if (handle != 0) nativeCompleteReminders(handle, id, bytes(state));
    }
    @Override public void completeSpeech(long id, boolean spoken) {
        if (handle != 0) nativeCompleteSpeech(handle, id, spoken);
    }
    @Override public void completeBrowserPhoto(long id, String data) {
        if (handle != 0) nativeCompleteBrowserPhoto(handle, id, bytes(data == null ? "" : data));
    }
    @Override public void completeGlass(long id, boolean supported, boolean enabled, boolean blur) {
        if (handle != 0) nativeCompleteGlass(handle, id, supported, enabled, blur);
    }
    @Override public void finish() {
        long live = handle;
        handle = 0;
        if (live != 0) nativeRelease(live);
    }

    private static native long nativeOpen(byte[] root) throws IOException;
    private static native void nativeReceive(long h, byte[] raw);
    private static native byte[] nativePoll(long h);
    private static native void nativeCompleteExport(long h, long id, byte[] error, boolean saved);
    private static native void nativeCompleteReminders(long h, long id, byte[] state);
    private static native void nativeCompleteSpeech(long h, long id, boolean spoken);
    private static native void nativeCompleteBrowserPhoto(long h, long id, byte[] data);
    private static native void nativeCompleteGlass(long h, long id, boolean supported, boolean enabled, boolean blur);
    private static native void nativeRelease(long h);
}
