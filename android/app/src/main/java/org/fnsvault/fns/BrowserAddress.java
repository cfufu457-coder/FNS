package org.fnsvault.fns;

import java.io.UnsupportedEncodingException;
import java.net.IDN;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;
import java.util.Locale;
import java.util.regex.Pattern;

/** HTTPS navigation policy; plain omnibox submissions may start a DuckDuckGo search. */
final class BrowserAddress {
    private static final int MAX_URL = 4096;
    private static final Pattern SCHEME = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]*:.*");
    private static final Pattern BARE_PORT =
            Pattern.compile("^(?:[^/:]+|\\[[0-9a-fA-F:]+\\]):[0-9]+(?:[/?#].*)?$");

    private static final Pattern SPACES = Pattern.compile("[\\s\\p{Z}]+");
    private static final Pattern LOCAL_OR_LITERAL = Pattern.compile(
            "localhost|localdomain|home\\.arpa|(?:[0-9]{1,3}\\.){3}[0-9]{1,3}|"
            + ".+\\.(?:localhost|localdomain|local|lan|intranet|internal|home|home\\.arpa|corp|onion)");
    private static final String PUNCTUATION = "()<>\"'«»“”.,;!?";

    private BrowserAddress() {}

    static String fromInput(String input) {
        String text = clean(input);
        if (text == null) return null;
        String address = parse(text, true);
        if (address != null) return bounded(address);
        // Never send rejected addresses, credentials or file paths to a third party.
        if (looksLikeAddress(text)) return null;
        try {
            return bounded("https://duckduckgo.com/?q=" + URLEncoder.encode(text, "UTF-8"));
        } catch (UnsupportedEncodingException impossible) {
            return null; // UTF-8 is required by Android and Java.
        }
    }

    static String fromNavigation(String input) {
        String text = clean(input);
        return text == null ? null : bounded(parse(text, false));
    }

    // WebView checks the encoded URL, not the original text a second time.
    private static String bounded(String url) {
        return url != null && url.length() <= MAX_URL ? url : null;
    }

    private static String clean(String input) {
        if (input == null || input.length() > MAX_URL) return null;
        for (int i = 0; i < input.length();) {
            int c = input.codePointAt(i);
            int type = Character.getType(c);
            if (c == '\\' || Character.isISOControl(c) || type == Character.FORMAT || type == Character.SURROGATE) return null;
            i += Character.charCount(c);
        }
        int start = 0, end = input.length();
        while (start < end && Character.isSpaceChar(input.charAt(start))) start++;
        while (end > start && Character.isSpaceChar(input.charAt(end - 1))) end--;
        String text = input.substring(start, end);
        return text.isEmpty() || text.startsWith("//") ? null : text;
    }

    private static boolean looksLikeAddress(String text) {
        if (text.indexOf('/') >= 0 || text.indexOf('@') >= 0) return true;
        String[] words = SPACES.split(text.toLowerCase(Locale.ROOT)
                .replace('\u3002', '.').replace('\uff0e', '.').replace('\uff61', '.'));
        if (words.length == 0) return true;
        // A year or a percentage can be a query; a numeric host must not be.
        String first = words[0];
        if (first.indexOf(':') >= 0 || first.indexOf('.') >= 0 || first.indexOf('[') >= 0
                || first.indexOf(']') >= 0 || (first.indexOf('%') >= 0 && !first.matches("[0-9]+%[!?]*"))
                || first.matches("[0-9]{8,}|0x[0-9a-f]+")) return true;
        // Direct HTTPS navigation was handled above. A local name embedded
        // in a sentence, possibly in quotes or with a port, isn't a search.
        for (String word : words) {
            int start = 0;
            while (start < word.length() && PUNCTUATION.indexOf(word.charAt(start)) >= 0) start++;
            if (word.contains("::") || (word.startsWith("[", start) && word.indexOf(':') >= 0)) return true;
            int end = start;
            while (end < word.length() && ":?#".indexOf(word.charAt(end)) < 0) end++;
            while (end > start && PUNCTUATION.indexOf(word.charAt(end - 1)) >= 0) end--;
            if (LOCAL_OR_LITERAL.matcher(word).region(start, end).matches()) return true;
        }
        return false;
    }

    private static String parse(String text, boolean infer) {
        String lower = text.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("https://")) {
            if (!infer || text.startsWith("/") || (SCHEME.matcher(text).matches() && !BARE_PORT.matcher(text).matches())) {
                return null;
            }
            text = "https://" + text;
        }
        try {
            URI uri = new URI(text);
            String scheme = uri.getScheme();
            if (!"https".equalsIgnoreCase(scheme)) return null;
            String authority = uri.getRawAuthority();
            if (authority == null || authority.isEmpty() || authority.indexOf('@') >= 0 ||
                    authority.indexOf('%') >= 0 || authority.endsWith(":")) return null;
            String host = uri.getHost();
            int port = uri.getPort();
            if (host == null) {
                // URI uses ASCII host parsing. Normalize Unicode names to the
                // same punycode form the Chromium address bar can display.
                String hostPart = authority;
                int colon = authority.lastIndexOf(':');
                if (colon >= 0) {
                    if (authority.indexOf(':') != colon) return null;
                    hostPart = authority.substring(0, colon);
                    String rawPort = authority.substring(colon + 1);
                    if (rawPort.isEmpty() || !rawPort.matches("[0-9]{1,5}")) return null;
                    port = Integer.parseInt(rawPort);
                }
                // Bound the *candidate* before IDN encoding. A long word
                // pasted into search isn't a hostname, and some encoders
                // throw rather than returning an invalid-label result.
                if (hostPart.length() > 253) return null;
                host = IDN.toASCII(hostPart, IDN.USE_STD3_ASCII_RULES);
                if (host.isEmpty() || new URI(scheme + "://" + host).getHost() == null) return null;
            }
            if (host.length() > 253 || port == 0 || port < -1 || port > 65535) return null;
            if (infer && !lower.startsWith("https://") &&
                    host.indexOf('.') < 0 && !host.equalsIgnoreCase("localhost") && !host.startsWith("[")) return null;
            StringBuilder result = new StringBuilder(scheme.toLowerCase(Locale.ROOT)).append("://")
                    .append(host.toLowerCase(Locale.ROOT));
            if (port != -1) result.append(':').append(port);
            String path = uri.getRawPath();
            result.append(path == null || path.isEmpty() ? "/" : path);
            if (uri.getRawQuery() != null) result.append('?').append(uri.getRawQuery());
            if (uri.getRawFragment() != null) result.append('#').append(uri.getRawFragment());
            return new URI(result.toString()).toASCIIString();
        } catch (IllegalArgumentException | URISyntaxException invalid) {
            return null;
        }
    }
}
