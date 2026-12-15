package org.fnsvault.fns;

import android.content.Context;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Single manual credential per exact HTTPS origin. Never exposed to a WebView,
 * exported or synced. The key stays in the device AndroidKeyStore. */
final class BrowserPasswords {
    static final int MAX_LOGIN = 256, MAX_PASSWORD = 1024;
    private static final int MAX_RECORDS = 128, MAX_BYTES = 12 * 1024, IV_BYTES = 12;
    private static final String ALIAS = "fns.browser.passwords.gcm.v1";
    private static final String DIRECTORY = "fns-browser-vault";
    private static final String TRANSFORM = "AES/GCM/NoPadding";
    private static final byte[] VERSION = { 'F', 'N', 'S', 1 };

    private BrowserPasswords() {}

    static final class Credential {
        final String login, password;
        Credential(String login, String password) { this.login = login; this.password = password; }
    }

    static String origin(String address) {
        String normalized = BrowserAddress.fromNavigation(address);
        return normalized == null ? null : BrowserAutofill.origin(normalized);
    }

    static boolean has(Context context, String origin) {
        try { return path(context, origin).isFile(); }
        catch (Exception unavailable) { return false; }
    }

    private static File path(Context context, String origin) throws Exception {
        if (origin == null || !origin.equals(origin(origin))) throw new IllegalArgumentException("Invalid origin");
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(aad(origin));
        StringBuilder name = new StringBuilder(70);
        for (byte b : digest) name.append(Character.forDigit((b & 255) >>> 4, 16))
               .append(Character.forDigit(b & 15, 16));
        return new File(new File(context.getNoBackupFilesDir(), DIRECTORY), name.append(".vault").toString());
    }

    private static byte[] aad(String origin) {
        return ("FNS Browser Password V1\n" + origin).getBytes(StandardCharsets.UTF_8);
    }

    private static SecretKey key(boolean allowCreate) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        java.security.Key existing = store.getKey(ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        if (existing != null || !allowCreate) throw new IOException("Device key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).setUserAuthenticationRequired(true);
        if (Build.VERSION.SDK_INT >= 30) {
            spec.setUserAuthenticationParameters(45, KeyProperties.AUTH_DEVICE_CREDENTIAL);
        } else {
            spec.setUserAuthenticationValidityDurationSeconds(45);
        }
        generator.init(spec.build());
        return generator.generateKey();
    }

    static synchronized void save(Context context, String origin, Credential value) throws Exception {
        if (!valid(value)) throw new IllegalArgumentException("Invalid credential");
        File target = path(context, origin), dir = target.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) throw new IOException("No vault directory");
        File[] entries = dir.listFiles((file, name) -> name.matches("[0-9a-f]{64}\\.vault"));
        if (entries == null || (!target.isFile() && entries.length >= MAX_RECORDS)) throw new IOException("Vault full");
        // Missing key + previously encrypted entries is a recovery error, not
        // a reason to silently replace the key or overwrite existing records.
        Cipher cipher = Cipher.getInstance(TRANSFORM);
        cipher.init(Cipher.ENCRYPT_MODE, key(entries.length == 0));
        cipher.updateAAD(aad(origin));
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != IV_BYTES) throw new IOException("Unexpected IV");
        byte[] plain = new JSONObject().put("login", value.login).put("password", value.password)
                .toString().getBytes(StandardCharsets.UTF_8);
        byte[] ciphertext;
        try { ciphertext = cipher.doFinal(plain); }
        finally { Arrays.fill(plain, (byte) 0); }
        if (VERSION.length + IV_BYTES + ciphertext.length > MAX_BYTES) throw new IOException("Vault record too large");
        AtomicFile atomic = new AtomicFile(target);
        FileOutputStream out = atomic.startWrite();
        try {
            out.write(VERSION);
            out.write(iv);
            out.write(ciphertext);
            atomic.finishWrite(out);
            if (!target.isFile() || target.length() != VERSION.length + iv.length + ciphertext.length) {
                throw new IOException("Vault save did not commit");
            }
        } catch (IOException failed) {
            atomic.failWrite(out);
            throw failed;
        }
    }

    static synchronized Credential read(Context context, String origin) throws Exception {
        File target = path(context, origin);
        if (!target.isFile()) return null;
        byte[] sealed;
        try (FileInputStream in = new AtomicFile(target).openRead()) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[2048];
            for (int n; (n = in.read(chunk)) != -1;) {
                if (buffer.size() + n > MAX_BYTES) throw new IOException("Vault record too large");
                buffer.write(chunk, 0, n);
            }
            sealed = buffer.toByteArray();
        }
        int start = VERSION.length + IV_BYTES;
        if (sealed.length < start + 16 || !Arrays.equals(VERSION, Arrays.copyOf(sealed, VERSION.length))) {
            throw new IOException("Invalid vault record");
        }
        Cipher cipher = Cipher.getInstance(TRANSFORM);
        cipher.init(Cipher.DECRYPT_MODE, key(false),
                new GCMParameterSpec(128, Arrays.copyOfRange(sealed, VERSION.length, start)));
        cipher.updateAAD(aad(origin));
        byte[] plain = cipher.doFinal(sealed, start, sealed.length - start);
        try {
            JSONObject decoded = new JSONObject(new String(plain, StandardCharsets.UTF_8));
            Credential result = new Credential(decoded.getString("login"), decoded.getString("password"));
            if (!valid(result)) throw new IOException("Invalid saved credential");
            return result;
        } finally { Arrays.fill(plain, (byte) 0); }
    }

    static synchronized void remove(Context context, String origin) throws Exception {
        File target = path(context, origin);
        new AtomicFile(target).delete();
        if (target.exists()) throw new IOException("Could not remove the vault record");
    }

    private static boolean valid(Credential value) {
        return value != null && validField(value.login, MAX_LOGIN) && validField(value.password, MAX_PASSWORD);
    }

    static boolean validField(String value, int limit) {
        return value != null && !value.isEmpty() && value.length() <= limit
                && value.indexOf('\0') < 0 && value.indexOf('\r') < 0 && value.indexOf('\n') < 0;
    }
}
