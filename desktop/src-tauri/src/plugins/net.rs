//! Network rules for plugins, as pure functions (no I/O) so they are unit-tested.
//! The actual request is made in `plugins.rs` with these checks in front of it.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

pub const MAX_TEXT: usize = 2_000_000;
pub const MAX_IMAGE: usize = 300_000;

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_multicast()
        || a == 0 // "this network"
        || a >= 240 // reserved
        || (a == 100 && (64..128).contains(&b)) // carrier-grade NAT
        || (a == 192 && b == 0 && c == 0) // IETF protocol assignments
        || (a == 192 && b == 0 && c == 2) // documentation
        || (a == 198 && (b == 18 || b == 19)) // benchmarking
        || (a == 198 && b == 51 && c == 100) // documentation
        || (a == 203 && b == 0 && c == 113)) // documentation
}

fn is_public_v6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_public_v4(v4);
    }
    let s = ip.segments();
    // NAT64 (64:ff9b::/96) carries an IPv4 address in its last 32 bits.
    if s[0] == 0x64 && s[1] == 0xff9b && s[2..6].iter().all(|x| *x == 0) {
        return is_public_v4(Ipv4Addr::new(
            (s[6] >> 8) as u8,
            s[6] as u8,
            (s[7] >> 8) as u8,
            s[7] as u8,
        ));
    }
    !(ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || (s[0] & 0xfe00) == 0xfc00 // unique local fc00::/7
        || (s[0] & 0xffc0) == 0xfe80 // link local fe80::/10
        || (s[0] == 0x2001 && s[1] == 0x0db8)) // documentation
}

/// True for an address on the public internet. Loopback, private LAN (your NAS, your router),
/// link-local, carrier-grade NAT and other special ranges are refused: a plugin must not reach them.
pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => is_public_v6(v6),
    }
}

/// Checks the parts of a URL before any connection: https only, a host that is on the allowed
/// list, and a real DNS name (no IP literal, no `localhost`).
pub fn check_target(scheme: &str, host: &str, allowed: &[String]) -> Result<(), String> {
    if scheme != "https" {
        return Err("seul https est autorisé".into());
    }
    let host = host.to_ascii_lowercase();
    let h = host.trim_matches(|c| c == '[' || c == ']');
    if h.parse::<IpAddr>().is_ok() {
        return Err("une adresse IP est interdite".into());
    }
    if h == "localhost"
        || h.ends_with(".localhost")
        || h.ends_with(".local")
        || h.ends_with(".internal")
    {
        return Err("hôte local interdit".into());
    }
    if !allowed.iter().any(|a| a.eq_ignore_ascii_case(&host)) {
        return Err(format!("hôte non autorisé : {host}"));
    }
    Ok(())
}

/// Among the addresses a name resolved to, returns the one to connect to. EVERY address must be
/// public: a name that also points at your LAN is refused (DNS rebinding).
pub fn pick_public_addr(addrs: &[SocketAddr]) -> Result<SocketAddr, String> {
    let first = addrs.first().ok_or("hôte introuvable")?;
    if addrs.iter().all(|a| is_public_ip(a.ip())) {
        Ok(*first)
    } else {
        Err("l'hôte pointe vers une adresse non publique".into())
    }
}

/// Appends a chunk without ever holding more than `max` bytes (the download is cut, not buffered).
pub fn push_capped(buf: &mut Vec<u8>, chunk: &[u8], max: usize) -> Result<(), String> {
    if buf.len() + chunk.len() > max {
        return Err("réponse trop volumineuse".into());
    }
    buf.extend_from_slice(chunk);
    Ok(())
}

/// The accepted image type for a `Content-Type` header (parameters ignored). SVG is refused.
pub fn image_type(content_type: &str) -> Option<&'static str> {
    let t = content_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    ["image/png", "image/jpeg", "image/webp", "image/gif"]
        .into_iter()
        .find(|k| *k == t)
}

pub fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16)
            | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
            | u32::from(*c.get(2).unwrap_or(&0));
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 {
            T[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if c.len() > 2 {
            T[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }
    fn hosts(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn public_addresses_are_accepted() {
        for a in [
            "8.8.8.8",
            "93.184.216.34",
            "151.101.1.69",
            "2606:4700:4700::1111",
            "2a00:1450:4007:80f::200e",
        ] {
            assert!(is_public_ip(ip(a)), "{a} should be public");
        }
    }

    #[test]
    fn local_private_and_special_addresses_are_refused() {
        for a in [
            "127.0.0.1",
            "127.1.2.3",
            "10.0.0.5",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "169.254.169.254",
            "0.0.0.0",
            "0.1.2.3",
            "255.255.255.255",
            "224.0.0.1",
            "240.0.0.1",
            "100.64.0.1",
            "100.127.255.255",
            "192.0.0.1",
            "192.0.2.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "fd12:3456::1",
            "ff02::1",
            "2001:db8::1",
            "::ffff:127.0.0.1",
            "::ffff:192.168.0.1",
            "64:ff9b::7f00:1",
        ] {
            assert!(!is_public_ip(ip(a)), "{a} should be refused");
        }
        // just outside the special ranges
        for a in [
            "172.15.0.1",
            "172.32.0.1",
            "100.63.0.1",
            "100.128.0.1",
            "198.20.0.1",
            "::ffff:8.8.8.8",
        ] {
            assert!(is_public_ip(ip(a)), "{a} should be public");
        }
    }

    #[test]
    fn target_must_be_https_on_an_allowed_name() {
        let ok = hosts(&["archive.org", "api.example.com"]);
        assert!(check_target("https", "archive.org", &ok).is_ok());
        assert!(check_target("https", "ARCHIVE.org", &ok).is_ok());
        assert!(
            check_target("http", "archive.org", &ok)
                .unwrap_err()
                .contains("https")
        );
        assert!(check_target("file", "archive.org", &ok).is_err());
        assert!(
            check_target("https", "evil.example.com", &ok)
                .unwrap_err()
                .contains("non autorisé")
        );
        assert!(check_target("https", "archive.org.evil.io", &ok).is_err());
        assert!(check_target("https", "archive.org", &[]).is_err());
    }

    #[test]
    fn target_refuses_ip_literals_and_local_names_even_if_listed() {
        let evil = hosts(&[
            "127.0.0.1",
            "[::1]",
            "::1",
            "192.168.1.10",
            "localhost",
            "nas.local",
            "app.localhost",
            "db.internal",
        ]);
        for h in [
            "127.0.0.1",
            "[::1]",
            "192.168.1.10",
            "localhost",
            "NAS.local",
            "app.localhost",
            "db.internal",
        ] {
            assert!(check_target("https", h, &evil).is_err(), "{h}");
        }
    }

    #[test]
    fn only_all_public_resolutions_are_accepted() {
        let a = |s: &str| SocketAddr::new(ip(s), 443);
        assert_eq!(
            pick_public_addr(&[a("8.8.8.8"), a("1.1.1.1")]).unwrap(),
            a("8.8.8.8")
        );
        assert!(pick_public_addr(&[a("8.8.8.8"), a("192.168.1.1")]).is_err()); // rebinding
        assert!(pick_public_addr(&[a("127.0.0.1")]).is_err());
        assert!(pick_public_addr(&[]).unwrap_err().contains("introuvable"));
    }

    #[test]
    fn download_is_cut_at_the_limit() {
        let mut buf = vec![];
        push_capped(&mut buf, b"abcd", 6).unwrap();
        push_capped(&mut buf, b"ef", 6).unwrap();
        assert_eq!(buf, b"abcdef");
        assert!(
            push_capped(&mut buf, b"g", 6)
                .unwrap_err()
                .contains("volumineuse")
        );
        assert_eq!(buf.len(), 6); // nothing was added
    }

    #[test]
    fn image_types() {
        assert_eq!(image_type("image/png"), Some("image/png"));
        assert_eq!(image_type("IMAGE/JPEG; charset=binary"), Some("image/jpeg"));
        assert_eq!(image_type(" image/webp "), Some("image/webp"));
        for bad in [
            "image/svg+xml",
            "text/html",
            "",
            "image/pngx",
            "application/octet-stream",
        ] {
            assert_eq!(image_type(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn base64_matches_the_reference_vectors() {
        for (input, out) in [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ] {
            assert_eq!(base64(input.as_bytes()), out);
        }
        assert_eq!(base64(&[0xff, 0xfe, 0xfd, 0x00]), "//79AA==");
    }
}
