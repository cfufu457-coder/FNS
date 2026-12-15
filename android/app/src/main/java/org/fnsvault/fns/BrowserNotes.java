package org.fnsvault.fns;

import android.content.Context;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Only native browser drafts, never the main FNS workspace. The browser
 * writes a new record without reading past drafts; Notes acknowledges each
 * stable ID only after committing its corresponding note. */
final class BrowserNotes {
    static final int MAX_CHARS = 2000;
    private static final int MAX_RECORDS = 16;
    private static final int MAX_BYTES = MAX_CHARS * 4;
    private static final String DIRECTORY = "fns-browser-inbox";
    private static final Pattern ID = Pattern.compile(
            "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");
    private static final String EXT = ".draft";

    private BrowserNotes() {}

    static boolean hasText(String text) {
        if (text == null || text.length() > MAX_CHARS) return false;
        for (int i = 0; i < text.length(); i++) {
            if (!Character.isWhitespace(text.charAt(i)) && !Character.isSpaceChar(text.charAt(i))) return true;
        }
        return false;
    }

    private static boolean isDraft(String name) {
        return name.endsWith(EXT) && ID.matcher(name.substring(0, name.length() - EXT.length())).matches();
    }

    private static File[] drafts(File dir) throws IOException {
        File[] entries = dir.listFiles((from, name) -> isDraft(name));
        if (entries == null) throw new IOException("Browser inbox unavailable");
        return entries;
    }

    static synchronized boolean stage(Context context, String input) {
        if (!hasText(input)) return false;
        byte[] text = input.trim().getBytes(StandardCharsets.UTF_8);
        File dir = new File(context.getNoBackupFilesDir(), DIRECTORY);
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) return false;
        try (RandomAccessFile file = new RandomAccessFile(new File(dir, ".lock"), "rw");
             FileLock held = file.getChannel().lock()) {
            if (drafts(dir).length >= MAX_RECORDS) return false;
            File[] temp = dir.listFiles((from, name) -> name.endsWith(".new")
                    && isDraft(name.substring(0, name.length() - 4)));
            if (temp != null) for (File partial : temp) partial.delete();
            File path;
            do { path = new File(dir, UUID.randomUUID().toString() + EXT); } while (path.exists());
            AtomicFile record = new AtomicFile(path);
            FileOutputStream out = record.startWrite();
            try {
                out.write(text);
                record.finishWrite(out);
                return path.isFile() && path.length() == text.length;
            } catch (IOException e) {
                record.failWrite(out);
                return false;
            }
        } catch (IOException | RuntimeException unavailable) {
            return false;
        }
    }

    static synchronized String read(Context context) {
        File dir = new File(context.getNoBackupFilesDir(), DIRECTORY);
        if (!dir.exists()) return "[]";
        try (RandomAccessFile file = new RandomAccessFile(new File(dir, ".lock"), "rw");
             FileLock held = file.getChannel().lock()) {
            File[] entries = drafts(dir);
            if (entries.length > MAX_RECORDS) return null;
            Arrays.sort(entries, Comparator.comparingLong(File::lastModified).thenComparing(File::getName));
            JSONArray result = new JSONArray();
            for (File path : entries) {
                try (FileInputStream in = new AtomicFile(path).openRead()) {
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    byte[] chunk = new byte[1024];
                    for (int n; (n = in.read(chunk)) != -1;) {
                        if (buffer.size() + n > MAX_BYTES) return null;
                        buffer.write(chunk, 0, n);
                    }
                    String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(buffer.toByteArray())).toString();
                    if (!hasText(text)) return null;
                    result.put(new JSONObject()
                            .put("id", path.getName().substring(0, path.getName().length() - EXT.length()))
                            .put("text", text));
                }
            }
            return result.toString();
        } catch (IOException | org.json.JSONException | RuntimeException unavailable) {
            return null;
        }
    }

    static synchronized boolean ack(Context context, String raw) {
        if (raw == null || raw.length() > 1024) return false;
        Set<String> ids = new HashSet<>();
        try {
            JSONArray input = new JSONArray(raw);
            if (input.length() > MAX_RECORDS) return false;
            for (int i = 0; i < input.length(); i++) {
                Object id = input.opt(i);
                if (!(id instanceof String) || !ID.matcher((String) id).matches() || !ids.add((String) id)) {
                    return false;
                }
            }
        } catch (org.json.JSONException invalid) {
            return false;
        }
        if (ids.isEmpty()) return true;
        File dir = new File(context.getNoBackupFilesDir(), DIRECTORY);
        if (!dir.exists()) return true;
        try (RandomAccessFile file = new RandomAccessFile(new File(dir, ".lock"), "rw");
             FileLock held = file.getChannel().lock()) {
            for (String id : ids) {
                File path = new File(dir, id + EXT);
                new AtomicFile(path).delete();
                if (path.exists()) return false;
            }
            return true;
        } catch (IOException | RuntimeException unavailable) {
            return false;
        }
    }
}
