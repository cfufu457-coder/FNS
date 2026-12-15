package org.fnsvault.fns;

import java.net.URI;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Builds one closed, top-frame-only autofill script. Called explicitly from
 * native browser chrome after an origin-bound entry was unlocked. No HTML
 * passwords are captured, no bridge is exposed, and no submit method is used.
 */
final class BrowserAutofill {
    private BrowserAutofill() {}

    static String origin(String address) {
        try {
            URI u = new URI(address);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getRawUserInfo() != null
                    || u.getHost() == null || u.getHost().isEmpty()) return null;
            int port = u.getPort();
            if (port == 0 || port > 65535) return null;
            String host = u.getHost().toLowerCase(Locale.ROOT);
            if (host.endsWith(".")) return null;
            return "https://" + host + (port == -1 || port == 443 ? "" : ":" + port);
        } catch (Exception invalid) { return null; }
    }

    private static String quote(String text) {
        return JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    static String script(String storedOrigin, String username, String password) {
        if (storedOrigin == null || !storedOrigin.equals(origin(storedOrigin)) || username == null
                || username.length() > 256 || password == null || password.isEmpty()
                || password.length() > 1024 || password.indexOf('\0') >= 0
                || password.indexOf('\r') >= 0 || password.indexOf('\n') >= 0) return null;
        return "(function(o,u,p){'use strict';"
             + "if(window.top!==window||location.protocol!=='https:'||location.origin!==o)return false;"
             + "const ac=x=>(x.getAttribute('autocomplete')||'').trim().toLowerCase();"
             + "const visible=x=>{if(x.disabled||x.readOnly||x.hidden||!x.isConnected||!x.getClientRects().length)return false;"
             + "const s=getComputedStyle(x);return s.display!=='none'&&s.visibility==='visible'&&s.opacity!=='0';};"
             + "const pw=Array.from(document.querySelectorAll('input')).filter(x=>x.type==='password'&&visible(x));"
             + "if(pw.length!==1||!pw[0].form||pw[0].value||/(?:new-password|one-time-code)/.test(ac(pw[0])))return false;"
             + "const f=pw[0].form,t=(f.getAttribute('target')||'').toLowerCase();"
             + "try{if((t&&t!=='_self')||new URL(f.getAttribute('action')||location.href,location.href).origin!==o)return false;}"
             + "catch(_){return false;}"
             + "const user=Array.from(f.elements).filter(x=>x instanceof HTMLInputElement&&"
             + "(x.type==='text'||x.type==='email'||x.type==='tel')&&visible(x)&&"
             + "!/(?:one-time-code|new-password|cc-|street-address|postal-code)/.test(ac(x)));"
             + "const marked=user.filter(x=>/(?:^|\\s)username(?:\\s|$)/.test(ac(x)));"
             + "const named=user.filter(x=>x.type==='email'||/(?:user|login|email|identifier|account)/i.test(x.name+' '+x.id));"
             + "const who=marked.length===1?marked[0]:marked.length===0&&named.length===1?named[0]:"
             + "marked.length===0&&named.length===0&&user.length===1?user[0]:null;"
             + "if(!who||!u||who.value&&who.value!==u||location.origin!==o)return false;"
             + "const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;"
             + "if(typeof set!=='function')return false;"
             + "set.call(who,u);set.call(pw[0],p);"
             + "for(const x of [who,pw[0]])for(const n of ['input','change'])x.dispatchEvent(new Event(n,{bubbles:true}));"
             + "return true;})(" + quote(storedOrigin) + "," + quote(username) + "," + quote(password) + ")";
    }
}
