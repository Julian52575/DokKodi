//! Captions: DLNA servers list SubRip files (`.srt`), browsers only read WebVTT.

/// Far above any real caption file; bounds what a hostile server makes us hold in memory.
pub const MAX_BYTES: usize = 2 * 1024 * 1024;

/// SubRip to WebVTT. A file that already is WebVTT is kept as it is.
pub fn to_webvtt(bytes: &[u8]) -> String {
    let text = decode(bytes);
    let text = text
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    if text.starts_with("WEBVTT") {
        return text;
    }
    let mut out = String::from("WEBVTT\n\n");
    for line in text.trim().lines() {
        // Only the decimal mark of the timestamps differs.
        if line.contains("-->") {
            out.push_str(&line.replace(',', "."));
        } else {
            out.push_str(line);
        }
        out.push('\n');
    }
    out
}

/// Old `.srt` files are often Latin-1, where each byte is the code point of its character.
fn decode(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_owned(),
        Err(_) => bytes.iter().map(|&b| char::from(b)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_subrip() {
        let srt = "\u{feff}1\r\n00:00:00,133 --> 00:00:02,200\r\nBonjour, vous\r\n\r\n2\r\n00:00:02,200 --> 00:00:03,901\r\nSalut\r\n";
        assert_eq!(
            to_webvtt(srt.as_bytes()),
            "WEBVTT\n\n1\n00:00:00.133 --> 00:00:02.200\nBonjour, vous\n\n2\n00:00:02.200 --> 00:00:03.901\nSalut\n"
        );
    }

    #[test]
    fn keeps_webvtt() {
        let vtt = "WEBVTT\n\n00:00.133 --> 00:02.200\nBonjour\n";
        assert_eq!(to_webvtt(vtt.as_bytes()), vtt);
    }

    #[test]
    fn reads_latin_1() {
        let srt = b"1\n00:00:00,000 --> 00:00:01,000\nd\xe9cors\n";
        assert!(to_webvtt(srt).ends_with("d\u{e9}cors\n"));
    }

    #[test]
    fn an_empty_file_has_no_cue() {
        assert_eq!(to_webvtt(b""), "WEBVTT\n\n");
    }
}
