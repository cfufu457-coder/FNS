package org.fnsvault.fns;

/** Plain JVM request parsing. No network, Android resources, or device needed. */
public final class BrowserAddressSmoke {
    private static void equals(String expected, String actual) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("Expected " + expected + ", got " + actual);
        }
    }

    public static void main(String[] args) {
        equals("https://example.com/", BrowserAddress.fromInput("example.com"));
        equals("https://example.com:8443/path?q=one#two",
                BrowserAddress.fromInput("  HTTPS://EXAMPLE.COM:8443/path?q=one#two  "));
        equals("https://localhost:7443/", BrowserAddress.fromInput("localhost:7443"));
        equals("https://127.0.0.1:7443/", BrowserAddress.fromInput("127.0.0.1:7443"));
        equals("https://[::1]:7443/", BrowserAddress.fromInput("[::1]:7443"));
        equals("https://xn--e1afmkfd.xn--p1ai/%D1%82%D0%B5%D1%81%D1%82",
                BrowserAddress.fromInput("пример.рф/тест"));
        equals("https://example.com/a%2Fb?mode=read#ref",
                BrowserAddress.fromNavigation("https://example.com/a%2Fb?mode=read#ref"));
        equals("https://duckduckgo.com/?q=chess", BrowserAddress.fromInput("  chess  "));
        equals("https://duckduckgo.com/?q=search+terms", BrowserAddress.fromInput("search terms"));
        equals("https://duckduckgo.com/?q=%D1%88%D0%B0%D1%85%D0%BC%D0%B0%D1%82%D1%8B",
                BrowserAddress.fromInput("шахматы"));
        equals("https://duckduckgo.com/?q=C%2B%2B+chess+%26+notes%3F",
                BrowserAddress.fromInput("C++ chess & notes?"));
        equals(null, BrowserAddress.fromNavigation("example.com"));
        equals(null, BrowserAddress.fromNavigation("search terms"));
        for (String invalid : new String[] {
                 "", "/tmp/file", "//example.com", "example.com private words",
                "localhost private words", "192.168.1.1 wrong", "internal.local wrong",
                "2130706433", "0x7f000001", "127.0.0.1:abc", "local/path",
                "https ://example.com", "secret@example.com", "example.com:bad",
                "http://example.com", "HTTPS:/example.com",
                "file:///android_asset/index.html", "content://example.org/item",
                "intent://example.com", "javascript:alert(1)", "data:text/html,test",
                "blob:https://example.com/id", "about:blank", "tel:1234", "market://browse",
                "https://user:pass@example.com/", "https://www.example.org@localhost/",
                "https://%61.example.org/", "https://example.com\\@localhost/",
                "https://example.com:\n443/", "https://example.com:65536/",
                "https://example.com:0/", "https://example.com:/", "https:///path",
                "https://example.com\u202E/", "https://"}) {
            equals(null, BrowserAddress.fromInput(invalid));
            equals(null, BrowserAddress.fromNavigation(invalid));
        }
        System.out.println("BrowserAddress: HTTPS, IPv4/IPv6, IDN, UTF-8 search and no disclosure of blocked addresses passed");
    }
}
