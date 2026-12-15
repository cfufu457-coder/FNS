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
    private static final Pattern SCHEME = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]*:.*");
    private static final Pattern BARE_PORT =
            Pattern.compile("^(?:[^/:]+|\\[[0-9a-fA-F:]+\\]):[0-9]+(?:[/?#].*)?$");

    private BrowserAddress() {}

    static String fromInput(String input) {
        String text = clean(input);
        if (text == null) return null;
        String address = parse(text, true);
        if (address != null) return address;
        // Never send rejected addresses, credentials or file paths to a third party.
        if (looksLikeAddress(text)) return null;
        try {
            return "https://duckduckgo.com/?q=" + URLEncoder.encode(text, "UTF-8");
        } catch (UnsupportedEncodingException impossible) {
            return null; // UTF-8 is required by Android and Java.
        }
    }

    static String fromNavigation(String input) {
        String text = clean(input);
        return text == null ? null : parse(text, false);
    }

    private static String clean(String input) {
        if (input == null || input.length() > 4096) return null;
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            if (c == '\\' || Character.isISOControl(c) || Character.getType(c) == Character.FORMAT) return null;
        }
        String text = input.trim();
        return text.isEmpty() || text.startsWith("//") ? null : text;
    }

    private static boolean looksLikeAddress(String text) {
        if (SCHEME.matcher(text).matches() || text.contains("://") || text.indexOf('@') >= 0) return true;
        int wordEnd = 0;
        while (wordEnd < text.length() && !Character.isWhitespace(text.charAt(wordEnd))
                && !Character.isSpaceChar(text.charAt(wordEnd))) wordEnd++;
        String first = text.substring(0, wordEnd);
        String lower = first.toLowerCase(Locale.ROOT);
        // This is intentionally conservative when a string resembles an
        // alternative/invalid URL. Ordinary words (including non-ASCII) fall through.
        return first.indexOf('/') >= 0 || first.indexOf(':') >= 0
                || first.indexOf('.') >= 0 || first.indexOf('\u3002') >= 0
                || first.indexOf('\uff0e') >= 0 || first.indexOf('\uff61') >= 0
                || first.indexOf('[') >= 0 || first.indexOf(']') >= 0 || first.indexOf('%') >= 0
                || lower.equals("localhost") || (wordEnd == text.length()
                && first.matches("(?i)[0-9]+|0x[0-9a-f]+"));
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
