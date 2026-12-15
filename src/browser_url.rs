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
        !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()) && p.parse::<u16>().is_ok()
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
    !host.is_empty()
        && !host.starts_with('.')
        && host
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

pub(super) fn address(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 8192 {
        return None;
    }
    if let Some((head, _)) = raw.split_once(':')
        && [
            "javascript",
            "data",
            "file",
            "content",
            "blob",
            "about",
            "chrome",
            "edge",
            "mailto",
            "ms-settings",
            "microsoft-edge",
        ]
        .iter()
        .any(|value| head.eq_ignore_ascii_case(value))
    {
        return None;
    }
    let completed = if raw.contains("://") {
        raw.to_owned()
    } else {
        format!("https://{raw}")
    };
    allowed(&completed).then_some(completed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn typed_addresses_default_to_https_without_searching() {
        assert_eq!(
            address("  example.test/a?b=c  ").as_deref(),
            Some("https://example.test/a?b=c")
        );
        assert_eq!(
            address("пример.рф:443").as_deref(),
            Some("https://пример.рф:443")
        );
        assert_eq!(
            address("http://[::1]:8080/").as_deref(),
            Some("http://[::1]:8080/")
        );
        assert!(allowed("http://127.0.0.1:8081/"));
        assert!(allowed("HTTPS://domain.test/"));
        assert!(address("look up something").is_none());
    }
    #[test]
    fn non_web_requests_and_ambiguous_authorities_are_blocked() {
        for s in [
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
            "https://[::1]x",
            "https://safe.test\u{202e}.example.test",
            "https://safe.test\n.example.test",
        ] {
            assert!(!allowed(s), "{s:?}");
            assert!(address(s).is_none(), "{s:?}");
        }
    }
}
