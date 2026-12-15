package org.fnsvault.fns;

/** Uses synthetic data only. Emits the exact production script for browser tests. */
public final class BrowserAutofillFixture {
    public static void main(String[] args) {
        expect("https://accounts.example.test", BrowserAutofill.origin("HTTPS://Accounts.Example.Test:443/login"));
        expect("https://accounts.example.test:8443", BrowserAutofill.origin("https://accounts.example.test:8443/login"));
        expect(null, BrowserAutofill.origin("http://accounts.example.test"));
        expect(null, BrowserAutofill.origin("https://fake@accounts.example.test"));
        expect(null, BrowserAutofill.origin("file:///local"));
        expect(null, BrowserAutofill.script("https://accounts.example.test/p", "alice", "sample"));
        String script=BrowserAutofill.script("https://accounts.example.test","test@example.invalid","sample-quote-\"-\\-\u2028");
        if(script==null)throw new AssertionError("Missing test script");
        System.out.println(script);
    }
    private static void expect(String a,String b) {
        if(!java.util.Objects.equals(a,b))throw new AssertionError("Origin normalization mismatch");
    }
}
