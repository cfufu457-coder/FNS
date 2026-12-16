//! Native browser chrome's conservative URL policy. The actual engine still
//! performs its own parsing; its navigation and resource events are checked
//! again before a target may be used.
const MAX_URI_CHARS: usize = 32768;

fn unsafe_chars(s: &str) -> bool {
    s.chars().any(|c| {
        c.is_control()
            || c.is_whitespace()
            || c == '\\'
            || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    })
}

pub(super) fn allowed(uri: &str) -> bool {
    if uri.len() > MAX_URI_CHARS || unsafe_chars(uri) {
        return false;
    }
    let Some((scheme, tail)) = uri.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return false;
    }
    let authority = tail.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains(['@', '%']) {
        return false;
    }
    let valid_port = |p: &str| {
        !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()) && p.parse::<u16>().is_ok_and(|n| n > 0)
    };
    if let Some(ip) = authority.strip_prefix('[') {
        return ip.split_once(']').is_some_and(|(address, rest)| {
            address.parse::<std::net::Ipv6Addr>().is_ok()
                && (rest.is_empty() || rest.strip_prefix(':').is_some_and(valid_port))
        });
    }
    let host = if let Some((host, port)) = authority.split_once(':') {
        if !valid_port(port) {
            return false;
        }
        host
    } else {
        authority
    };
    // Keep the app's reserved origin (including aliases, ports and subdomains)
    // out of the web controller even on redirects and subresource requests.
    let normalized = host.trim_end_matches('.').to_ascii_lowercase();
    normalized != "fns.invalid"
        && !normalized.ends_with(".fns.invalid")
        && !host.is_empty()
        && !host.starts_with('.')
        && host
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

const SEARCH: &str = "https://duckduckgo.com/?q=";

fn direct_host(uri: &str) -> Option<&str> {
    let (_, tail) = uri.split_once("://")?;
    let authority = tail.split(['/', '?', '#']).next()?;
    if authority.starts_with('[') {
        authority.strip_prefix('[')?.split_once(']').map(|(host, _)| host)
    } else {
        Some(authority.split(':').next()?)
    }
}

fn local_name(host: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    [
        "localhost", "localdomain", "local", "lan", "intranet", "internal",
        "home", "home.arpa", "corp", "onion",
    ]
    .iter()
    .any(|tld| host.strip_suffix(tld).is_some_and(|p| p.ends_with('.')))
        || matches!(host.as_str(), "localhost" | "localdomain" | "home.arpa")
}

fn public_ip4(ip: std::net::Ipv4Addr) -> bool {
    let [a,b,_,_] = ip.octets();
    !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_multicast()
        || ip.is_documentation() || ip.is_broadcast() || a == 0 || a >= 240
        || (a == 100 && (64..=127).contains(&b)) || (a == 198 && matches!(b,18|19)))
}

fn public_ip6(ip: std::net::Ipv6Addr) -> bool {
    // All currently allocated IPv6 global-unicast addresses fall in 2000::/3.
    // Exclude the documentation range and apply IPv4 rules to mapped addresses.
    ip.to_ipv4_mapped().map_or_else(
        || ip.segments()[0] & 0xE000 == 0x2000 && !ip.segments().starts_with(&[0x2001,0x0db8]),
        public_ip4,
    )
}

fn public_entry_host(host: &str) -> bool {
    let host = host.trim_end_matches('.');
    if let Ok(ip) = host.parse::<std::net::Ipv4Addr>() { return public_ip4(ip); }
    if let Ok(ip) = host.parse::<std::net::Ipv6Addr>() { return public_ip6(ip); }
    let Some((_, last)) = host.rsplit_once('.') else { return false; };
    // Do not let the engine reinterpret decimal, octal, hex or shortened IPv4
    // spellings as network destinations. Only an ordinary host or canonical
    // address may go directly; malformed/address-like input is never searched.
    let numeric_tail = last.bytes().all(|c| c.is_ascii_digit())
        || last.as_bytes().get(..2).is_some_and(|prefix| prefix.eq_ignore_ascii_case(b"0x"))
           && last.as_bytes().get(2..).is_some_and(|tail| tail.iter().all(u8::is_ascii_hexdigit));
    !local_name(host)
        && !numeric_tail
        && host.len() <= 253
        && last.chars().any(char::is_alphabetic)
        && host.split('.').all(|label|
            !label.is_empty() && label.len() <= 63
                && !label.starts_with('-') && !label.ends_with('-')
                && label.chars().all(|c| c.is_alphanumeric() || c == '-')
        )
}

fn resembles_address(token: &str) -> bool {
    let hex_address = token.as_bytes().get(..2).is_some_and(|p|p.eq_ignore_ascii_case(b"0x"))
        && token.as_bytes().get(2..).is_some_and(|p|!p.is_empty() && p.iter().all(u8::is_ascii_hexdigit));
    hex_address || token.contains(['/', '@', '[', ']', ':'])
        || token.trim_end_matches('.').contains('.')
        || token.bytes().all(|c|c.is_ascii_digit()) && token.len() >= 8
}

fn private_reference(token: &str) -> bool {
    let normalized = token.replace(['。', '．', '｡'], ".");
    let token = normalized.trim_matches([
        '(', ')', '<', '>', '"', '\'', '«', '»', '“', '”', ',', ';', '.', '!', '?',
    ]);
    let host = if let Some(after) = token.strip_prefix('[') {
        after.split_once(']').map_or(token, |(ip, _)| ip)
    } else if token.parse::<std::net::Ipv6Addr>().is_ok() {
        token
    } else {
        token.split([':', '/', '?', '#']).next().unwrap_or_default()
    };
    local_name(host)
        || host.parse::<std::net::Ipv4Addr>().is_ok_and(|ip|!public_ip4(ip))
        || host.parse::<std::net::Ipv6Addr>().is_ok_and(|ip|!public_ip6(ip))
}

fn search_address(query: &str) -> String {
    const HEX: &[u8;16] = b"0123456789ABCDEF";
    let mut url = String::with_capacity(SEARCH.len() + query.len()*3);
    url.push_str(SEARCH);
    for b in query.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            url.push(char::from(b));
        } else {
            url.push('%');
            url.push(char::from(HEX[usize::from(b>>4)]));
            url.push(char::from(HEX[usize::from(b&15)]));
        }
    }
    url
}

/// Called on explicit Go/Enter only. Nothing here resolves DNS, fetches search
/// suggestions, or sends a partially typed address to anyone.
pub(super) fn address(raw: &str) -> Option<String> {
    if raw.chars().any(|c| c.is_control() || c == '\\'
        || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) {
        return None;
    }
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 8192 { return None; }
    let has_scheme = raw.contains("://");
    let completed = if has_scheme { raw.to_owned() } else { format!("https://{raw}") };
    if allowed(&completed) && direct_host(&completed).is_some_and(public_entry_host) {
        return Some(completed);
    }
    // Never ask the search service what to do with a pasted URL, host, port,
    // address-like malformed text, or known local host embedded in a phrase.
    let mut words = raw.split_whitespace();
    let first = words.next()?;
    if raw.contains(['/', '@']) || resembles_address(first) || private_reference(first)
        || words.any(private_reference)
    {
        return None;
    }
    Some(search_address(raw))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn public_hostnames_and_http_urls_are_opened_not_searched() {
        assert_eq!(
            address("  example.test/a?b=c  ").as_deref(),
            Some("https://example.test/a?b=c")
        );
        assert_eq!(
            address("пример.рф:443").as_deref(),
            Some("https://пример.рф:443")
        );
        assert_eq!(
            address("https://[2606:4700:4700::1111]:8080/").as_deref(),
            Some("https://[2606:4700:4700::1111]:8080/")
        );
        assert!(allowed("http://127.0.0.1:8081/"));
        assert!(allowed("HTTPS://domain.test/"));
        assert_eq!(address("HTTPS://domain.test/").as_deref(),Some("HTTPS://domain.test/"));
        assert_eq!(address("example.org").as_deref(),Some("https://example.org"));
        assert_eq!(address("8.8.8.8").as_deref(),Some("https://8.8.8.8"));
    }
    #[test]
    fn search_terms_are_escaped_utf8_at_one_https_origin() {
        assert_eq!(address("  look up something  ").as_deref(),Some("https://duckduckgo.com/?q=look%20up%20something"));
        assert_eq!(address("шахматы").as_deref(),Some("https://duckduckgo.com/?q=%D1%88%D0%B0%D1%85%D0%BC%D0%B0%D1%82%D1%8B"));
        assert_eq!(address("C++ & A=B #? 100%").as_deref(),Some("https://duckduckgo.com/?q=C%2B%2B%20%26%20A%3DB%20%23%3F%20100%25"));
        assert_eq!(address("2026").as_deref(),Some("https://duckduckgo.com/?q=2026"));
        assert_eq!(address("100% glass").as_deref(),Some("https://duckduckgo.com/?q=100%25%20glass"));
        assert_eq!(address("FNS 2.3.1").as_deref(),Some("https://duckduckgo.com/?q=FNS%202.3.1"));
        assert_eq!(address("local home ideas").as_deref(),Some("https://duckduckgo.com/?q=local%20home%20ideas"));
    }
    #[test]
    fn local_names_addresses_and_failed_url_attempts_are_never_sent_to_search() {
        for s in ["localhost", "localhost:8080", "router.local", "lab.internal.", "home.arpa",
          "http://nas/", "http://localhost:8500/notes", "192.168.11.3", "http://[::1]/",
          "http://[fd00:88::1]/", "http://[::ffff:127.0.0.1]/", "http://[fe80::1]/",
          "127.1", "0177.0.0.1", "0x7f.0.0.1", "0x7f000001", "2130706433", "http://2130706433",
          "http://100.64.5.6", "http://169.254.1.1", "http://10.12.3.4",
          "why 127.0.0.1", "настройка роутера router.local!", "help [::1]:8080", "127。0。0。1",
          "найти «localhost»", "local router.home.arpa.", "office ROUTER。INTERNAL",
          "file /home/notes", "contact test@example.org", "folder example.org/path",
          "example..org", "https://", "https://example.org extra", "https:/example.org",
          "example.org:invalid", "http://www.example.org/:stuff\nline", "/home/user/readme",
          "", "   ", "ftp://example.org/anything", "https://user:pass@example.org",
        ] {
            assert!(address(s).is_none(), "{s:?} became {:?}", address(s));
        }
        // The new restriction only concerns submissions to the omnibox.
        assert!(allowed("http://127.0.0.1:8080/"));
    }
    #[test]
    fn non_web_requests_and_ambiguous_authorities_are_blocked() {
        for s in [
            "https://workspace.fns.invalid/index.html",
            "HTTP://WORKSPACE.FnS.InVaLiD.:81/",
            "https://sub.workspace.fns.invalid/",
            "file:///C:/test.txt",
            "javascript:alert(1)",
            "data:text/html,test",
            "content://picker/test",
            "mailto:test@example.test",
            "chrome://settings",
            "edge://settings",
            "about:blank",
            "blob:https://example.test/test",
            "microsoft-edge:https://example.test",
            "http:example.test",
            "https:///test",
            "https://@example.test",
            "https://safe.test@example.test",
            "https://%61.example.test",
            "https://safe.test\\@example.test/",
            "https://host.test:99999",
            "https://host.test:0",
            "https://[::1]x",
            "https://safe.test\u{202e}.example.test",
            "https://safe.test\n.example.test",
        ] {
            assert!(!allowed(s), "{s:?}");
            assert!(address(s).is_none(), "{s:?}");
        }
    }
}
