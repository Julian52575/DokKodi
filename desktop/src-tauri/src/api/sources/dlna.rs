//! UPnP/DLNA MediaServer client: device description, then ContentDirectory Browse over SOAP.

use std::{collections::HashSet, time::Duration};

use reqwest::{Client, Url};
use roxmltree::{Document, Node};

use super::SourceError;

/// Paths minidlna, Plex, Jellyfin and Synology serve their description at, tried when the user gives a bare host.
const DESCRIPTION_PATHS: &[&str] = &[
    "/rootDesc.xml",
    "/description.xml",
    "/dms/description.xml",
    "/DeviceDescription.xml",
];
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const PAGE: u32 = 200;
/// Bounds a hostile or looping server: folders are not nested deeper in practice.
const MAX_DEPTH: usize = 12;
const MAX_ITEMS: usize = 20_000;

#[derive(Debug, Clone)]
pub struct Server {
    pub name: String,
    pub control_url: Url,
    pub service_type: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub kind: &'static str,
    pub mime: String,
    pub url: Url,
    /// The caption file listed next to the media, SubRip or WebVTT.
    pub captions: Option<Url>,
}

const CAPTION_MIMES: [&str; 4] = [
    "text/srt",
    "text/vtt",
    "application/x-subrip",
    "application/x-srt",
];

/// The type and address of a `<res>` served over plain HTTP.
fn http_res(res: Node, base: &Url) -> Option<(String, Url)> {
    let mut protocol = res.attribute("protocolInfo")?.split(':');
    if protocol.next() != Some("http-get") {
        return None;
    }
    let mime = protocol.nth(1).unwrap_or("application/octet-stream");
    let url = base.join(res.text().unwrap_or_default().trim()).ok()?;
    (url.scheme() == "http").then(|| (mime.to_owned(), url))
}

pub fn client() -> Client {
    Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .build()
        .expect("static reqwest config")
}

/// `host:port`, `http://host:port` or the full description URL.
pub fn parse_address(input: &str) -> Result<Url, SourceError> {
    let input = input.trim();
    if input.is_empty() {
        return Err(SourceError::InvalidAddress("adresse vide".into()));
    }
    let with_scheme = if input.contains("://") {
        input.to_owned()
    } else {
        format!("http://{input}")
    };
    let url = Url::parse(&with_scheme).map_err(|e| SourceError::InvalidAddress(e.to_string()))?;
    match url.scheme() {
        "http" => {}
        other => return Err(SourceError::UnsupportedProtocol(other.to_owned())),
    }
    if url.host_str().is_none() {
        return Err(SourceError::InvalidAddress("hôte manquant".into()));
    }
    Ok(url)
}

/// Finds and checks the device description: a MediaServer with a ContentDirectory service.
pub async fn discover(http: &Client, address: &Url) -> Result<Server, SourceError> {
    let candidates: Vec<Url> = if address.path() == "/" {
        DESCRIPTION_PATHS
            .iter()
            .filter_map(|p| address.join(p).ok())
            .collect()
    } else {
        vec![address.clone()]
    };
    let mut last = SourceError::NotUpnp("aucune description UPnP trouvée".into());
    for url in candidates {
        let res = http
            .get(url.clone())
            .timeout(REQUEST_TIMEOUT)
            .send()
            .await
            .map_err(|e| SourceError::Unreachable(e.to_string()))?;
        if !res.status().is_success() {
            last = SourceError::NotUpnp(format!("{url} a répondu {}", res.status()));
            continue;
        }
        let body = res
            .text()
            .await
            .map_err(|e| SourceError::Unreachable(e.to_string()))?;
        match parse_description(&body, &url) {
            Err(SourceError::NotUpnp(d)) => last = SourceError::NotUpnp(d),
            other => return other,
        }
    }
    Err(last)
}

fn child<'a>(n: Node<'a, 'a>, name: &str) -> Option<Node<'a, 'a>> {
    n.children().find(|c| c.tag_name().name() == name)
}

fn text(n: Node, name: &str) -> String {
    child(n, name)
        .and_then(|c| c.text())
        .unwrap_or_default()
        .trim()
        .to_owned()
}

pub fn parse_description(xml: &str, at: &Url) -> Result<Server, SourceError> {
    let doc = Document::parse(xml).map_err(|e| SourceError::NotUpnp(e.to_string()))?;
    let root = doc.root_element();
    if root.tag_name().name() != "root" {
        return Err(SourceError::NotUpnp(
            "pas une description de périphérique UPnP".into(),
        ));
    }
    let base = match text(root, "URLBase") {
        b if b.is_empty() => at.clone(),
        b => Url::parse(&b).unwrap_or_else(|_| at.clone()),
    };
    let device = root
        .descendants()
        .find(|n| {
            n.has_tag_name("device") && text(*n, "deviceType").contains(":device:MediaServer:")
        })
        .ok_or_else(|| {
            let kind = root
                .descendants()
                .find(|n| n.has_tag_name("deviceType"))
                .and_then(|n| n.text())
                .unwrap_or("inconnu");
            SourceError::NotMediaServer(kind.trim().to_owned())
        })?;
    let service = device
        .descendants()
        .find(|n| {
            n.has_tag_name("service")
                && text(*n, "serviceType").contains(":service:ContentDirectory:")
        })
        .ok_or(SourceError::NoContentDirectory)?;
    let control_url = base
        .join(&text(service, "controlURL"))
        .map_err(|e| SourceError::NotUpnp(format!("controlURL invalide: {e}")))?;
    Ok(Server {
        name: text(device, "friendlyName"),
        control_url,
        service_type: text(service, "serviceType"),
    })
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

struct Page {
    didl: String,
    returned: u32,
    total: u32,
}

async fn browse_page(
    http: &Client,
    server: &Server,
    object_id: &str,
    start: u32,
) -> Result<Page, SourceError> {
    let st = &server.service_type;
    let body = format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:Browse xmlns:u="{st}"><ObjectID>{}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>{start}</StartingIndex><RequestedCount>{PAGE}</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>"#,
        escape(object_id)
    );
    let res = http
        .post(server.control_url.clone())
        .timeout(REQUEST_TIMEOUT)
        .header("Content-Type", r#"text/xml; charset="utf-8""#)
        .header("SOAPACTION", format!("\"{st}#Browse\""))
        .body(body)
        .send()
        .await
        .map_err(|e| SourceError::Unreachable(e.to_string()))?;
    let status = res.status();
    let xml = res
        .text()
        .await
        .map_err(|e| SourceError::Unreachable(e.to_string()))?;
    if !status.is_success() {
        return Err(SourceError::BrowseFailed(format!(
            "Browse a répondu {status}"
        )));
    }
    let doc = Document::parse(&xml).map_err(|e| SourceError::BrowseFailed(e.to_string()))?;
    let field = |name: &str| {
        doc.descendants()
            .find(|n| n.has_tag_name(name))
            .and_then(|n| n.text())
            .unwrap_or_default()
            .to_owned()
    };
    if doc.descendants().all(|n| !n.has_tag_name("Result")) {
        return Err(SourceError::BrowseFailed(
            "réponse Browse sans Result".into(),
        ));
    }
    Ok(Page {
        didl: field("Result"),
        returned: field("NumberReturned").parse().unwrap_or(0),
        total: field("TotalMatches").parse().unwrap_or(0),
    })
}

/// Containers to descend into, and the playable items of one DIDL-Lite page.
pub fn parse_didl(didl: &str, base: &Url) -> Result<(Vec<String>, Vec<Item>), SourceError> {
    if didl.trim().is_empty() {
        return Ok((vec![], vec![]));
    }
    let doc = Document::parse(didl)
        .map_err(|e| SourceError::BrowseFailed(format!("DIDL-Lite invalide: {e}")))?;
    let mut containers = vec![];
    let mut items = vec![];
    for n in doc.root_element().children().filter(Node::is_element) {
        let Some(id) = n.attribute("id") else {
            continue;
        };
        match n.tag_name().name() {
            "container" => containers.push(id.to_owned()),
            "item" => {
                let class = text(n, "class");
                let kind = if class.starts_with("object.item.videoItem") {
                    "video"
                } else if class.starts_with("object.item.audioItem") {
                    "audio"
                } else {
                    continue;
                };
                let (captions, media): (Vec<_>, Vec<_>) = n
                    .children()
                    .filter(|c| c.has_tag_name("res"))
                    .filter_map(|c| http_res(c, base))
                    .partition(|(mime, _)| CAPTION_MIMES.contains(&mime.as_str()));
                let Some((mime, url)) = media.into_iter().next() else {
                    continue;
                };
                items.push(Item {
                    id: id.to_owned(),
                    title: text(n, "title"),
                    kind,
                    mime,
                    url,
                    captions: captions.into_iter().next().map(|(_, url)| url),
                });
            }
            _ => {}
        }
    }
    Ok((containers, items))
}

/// Walks the whole tree from the root; the same file listed under several views (minidlna's "All Video", "Folders", …) is kept once.
pub async fn catalog(http: &Client, server: &Server) -> Result<Vec<Item>, SourceError> {
    let mut stack = vec![("0".to_owned(), 0usize)];
    let mut seen_containers = HashSet::new();
    let mut seen_urls = HashSet::new();
    let mut items = vec![];
    while let Some((id, depth)) = stack.pop() {
        if depth > MAX_DEPTH || !seen_containers.insert(id.clone()) {
            continue;
        }
        let mut start = 0;
        loop {
            let page = browse_page(http, server, &id, start).await?;
            let (containers, found) = parse_didl(&page.didl, &server.control_url)?;
            stack.extend(containers.into_iter().map(|c| (c, depth + 1)));
            items.extend(
                found
                    .into_iter()
                    .filter(|i| seen_urls.insert(i.url.clone())),
            );
            if items.len() >= MAX_ITEMS {
                items.truncate(MAX_ITEMS);
                return Ok(sorted(items));
            }
            start += page.returned;
            if page.returned == 0 || start >= page.total {
                break;
            }
        }
    }
    Ok(sorted(items))
}

fn sorted(mut items: Vec<Item>) -> Vec<Item> {
    items.sort_by_cached_key(|a| a.title.to_lowercase());
    items
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn at() -> Url {
        Url::parse("http://10.0.0.2:8200/rootDesc.xml").unwrap()
    }

    #[test]
    fn addresses() {
        assert_eq!(
            parse_address("10.0.0.2:8200").unwrap().as_str(),
            "http://10.0.0.2:8200/"
        );
        assert_eq!(
            parse_address(" http://nas/desc.xml ").unwrap().path(),
            "/desc.xml"
        );
        assert!(
            matches!(parse_address("smb://nas/assets"), Err(SourceError::UnsupportedProtocol(p)) if p == "smb")
        );
        assert!(matches!(
            parse_address("https://nas"),
            Err(SourceError::UnsupportedProtocol(_))
        ));
        assert!(matches!(
            parse_address(""),
            Err(SourceError::InvalidAddress(_))
        ));
        assert!(matches!(
            parse_address("http://"),
            Err(SourceError::InvalidAddress(_))
        ));
    }

    #[test]
    fn reads_a_media_server_description() {
        let s = parse_description(&fixtures::description("/ctl/ContentDir"), &at()).unwrap();
        assert_eq!(s.name, "DokKodi NAS");
        assert_eq!(
            s.control_url.as_str(),
            "http://10.0.0.2:8200/ctl/ContentDir"
        );
        assert_eq!(
            s.service_type,
            "urn:schemas-upnp-org:service:ContentDirectory:1"
        );
    }

    #[test]
    fn rejects_other_devices() {
        let router = r#"<root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType></device></root>"#;
        assert!(
            matches!(parse_description(router, &at()), Err(SourceError::NotMediaServer(k)) if k.contains("InternetGateway"))
        );
        assert!(matches!(
            parse_description("<html></html>", &at()),
            Err(SourceError::NotUpnp(_))
        ));
        assert!(matches!(
            parse_description("not xml", &at()),
            Err(SourceError::NotUpnp(_))
        ));
        let no_cd = r#"<root><device><deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType><serviceList/></device></root>"#;
        assert!(matches!(
            parse_description(no_cd, &at()),
            Err(SourceError::NoContentDirectory)
        ));
    }

    #[test]
    fn keeps_playable_items_and_lists_containers() {
        let (containers, items) = parse_didl(&fixtures::didl_root(), &at()).unwrap();
        assert_eq!(containers, ["64"]);
        assert_eq!(items.len(), 1, "the image is skipped");
        assert_eq!(items[0].title, "Gumball 1");
        assert_eq!(items[0].mime, "video/x-matroska");
        assert_eq!(
            items[0].url.as_str(),
            "http://10.0.0.2:8200/MediaItems/1.mkv"
        );
        assert_eq!(items[0].captions, None);
    }

    #[test]
    fn finds_the_captions_wherever_they_are_listed() {
        let didl = r#"<DIDL-Lite><item id="1"><title>A</title><class>object.item.videoItem</class><res protocolInfo="http-get:*:text/srt:*">/Captions/1.srt</res><res protocolInfo="rtsp:*:video/mp4:*">rtsp://nas/1</res><res protocolInfo="http-get:*:video/mp4:*">/MediaItems/1.mp4</res></item></DIDL-Lite>"#;
        let (_, items) = parse_didl(didl, &at()).unwrap();
        assert_eq!(items[0].url.path(), "/MediaItems/1.mp4");
        assert_eq!(items[0].mime, "video/mp4");
        assert_eq!(
            items[0].captions.as_ref().map(Url::path),
            Some("/Captions/1.srt")
        );
    }

    #[test]
    fn captions_alone_are_not_a_media() {
        let didl = r#"<DIDL-Lite><item id="1"><class>object.item.videoItem</class><res protocolInfo="http-get:*:text/srt:*">/Captions/1.srt</res></item></DIDL-Lite>"#;
        assert_eq!(parse_didl(didl, &at()).unwrap().1, []);
    }

    /// Shared with the server tests, which run a fake DLNA server.
    pub mod fixtures {
        pub fn description(control: &str) -> String {
            format!(
                r#"<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType><friendlyName>DokKodi NAS</friendlyName><serviceList><service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/ctl/ConnectionMgr</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType><controlURL>{control}</controlURL></service></serviceList></device></root>"#
            )
        }

        const DIDL_OPEN: &str = r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">"#;

        pub fn didl_root() -> String {
            format!(
                r#"{DIDL_OPEN}<container id="64" parentID="0"><dc:title>Folders</dc:title><upnp:class>object.container.storageFolder</upnp:class></container><item id="1" parentID="0"><dc:title>Gumball 1</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:video/x-matroska:*">/MediaItems/1.mkv</res></item><item id="9" parentID="0"><dc:title>Cover</dc:title><upnp:class>object.item.imageItem.photo</upnp:class><res protocolInfo="http-get:*:image/png:*">/MediaItems/9.png</res></item></DIDL-Lite>"#
            )
        }

        /// The folder view lists Gumball 1 again (same file) plus a WebM.
        pub fn didl_folder(base: &str) -> String {
            format!(
                r#"{DIDL_OPEN}<item id="64$1" parentID="64"><dc:title>Gumball 1</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:video/x-matroska:*">{base}/MediaItems/1.mkv</res></item><item id="64$2" parentID="64"><dc:title>MrBeast Games</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:video/webm:*">{base}/MediaItems/2.webm</res><res protocolInfo="http-get:*:text/srt:*">{base}/Captions/2.srt</res></item></DIDL-Lite>"#
            )
        }
    }
}
