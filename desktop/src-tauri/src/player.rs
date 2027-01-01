//! The media player's streams. Opening a media checks its origin and gives a stream id; the webview's
//! `<video>` only ever reads `/player/streams/{id}` on loopback and never learns the origin's address.

use std::{collections::HashMap, sync::Arc, time::Duration};

use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
// The TLS-enabled reqwest: plugin streams are https.
use tauri_plugin_http::reqwest::{self, Client, Url};
use tokio::sync::RwLock;

use crate::{
    api::{
        config,
        sources::{SourceError, Sources},
    },
    plugins,
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const OPEN_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_REDIRECTS: usize = 5;

/// What to play: an item of a source's catalog, or a stream a plugin found.
#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum Origin {
    Nas { source_id: String, media_id: String },
    Plugin { plugin_id: String, url: String },
}

/// `error` is a code the UI maps to its own message; `detail` is the technical cause.
#[derive(Debug, Serialize)]
pub struct StreamError {
    error: &'static str,
    detail: String,
}

impl StreamError {
    fn new(error: &'static str, detail: impl ToString) -> Self {
        Self {
            error,
            detail: detail.to_string(),
        }
    }
}

impl From<SourceError> for StreamError {
    fn from(e: SourceError) -> Self {
        let (_, error, detail) = e.parts();
        Self { error, detail }
    }
}

/// An origin that was checked: every later request goes to this address, through this client.
#[derive(Clone)]
struct Stream {
    client: Client,
    url: Url,
    /// Used when the origin does not name a type.
    mime: String,
}

#[derive(Clone, Default)]
pub struct Player {
    pub sources: Sources,
    streams: Arc<RwLock<HashMap<String, Stream>>>,
}

fn is_media(content_type: &str) -> bool {
    let t = content_type.trim().to_ascii_lowercase();
    t.starts_with("video/")
        || t.starts_with("audio/")
        || t.starts_with("application/ogg")
        || t.starts_with("application/octet-stream")
}

/// Asks for one byte: enough to know that the origin answers, without downloading the media.
async fn probe(client: &Client, url: &Url) -> Result<reqwest::Response, StreamError> {
    client
        .get(url.clone())
        .header(header::RANGE, "bytes=0-0")
        .timeout(OPEN_TIMEOUT)
        .send()
        .await
        .map_err(|e| StreamError::new("unreachable", e))
}

fn check_status(res: &reqwest::Response) -> Result<(), StreamError> {
    if res.status().is_success() {
        Ok(())
    } else {
        Err(StreamError::new("unavailable", res.status()))
    }
}

/// Where a redirect leads, and the host allowed for it. Media hosts send to their own storage servers
/// (archive.org to ia800.us.archive.org), so subdomains of an allowed host are accepted, nothing else.
fn redirect(from: &Url, location: &str, allowed: &[String]) -> Result<(Url, Vec<String>), String> {
    let to = from.join(location).map_err(|e| e.to_string())?;
    let host = to.host_str().unwrap_or_default().to_ascii_lowercase();
    let known = allowed.iter().any(|a| {
        let a = a.to_ascii_lowercase();
        host == a || host.ends_with(&format!(".{a}"))
    });
    if !known {
        return Err(format!("redirection vers un hôte non autorisé : {host}"));
    }
    Ok((to, vec![host]))
}

impl Player {
    async fn store(&self, stream: Stream) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        self.streams.write().await.insert(id.clone(), stream);
        id
    }

    async fn open_nas(&self, source: &str, media: &str) -> Result<String, StreamError> {
        let item = self.sources.item(source, media).await?;
        let client = Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .no_proxy()
            .build()
            .map_err(|e| StreamError::new("unreachable", e))?;
        check_status(&probe(&client, &item.url).await?)?;
        Ok(self
            .store(Stream {
                client,
                url: item.url,
                mime: item.mime,
            })
            .await)
    }

    /// Same rules as a plugin's own requests (`plugins/fetch.rs`), applied again to each redirect.
    async fn open_web(&self, url: &str, allowed: &[String]) -> Result<String, StreamError> {
        let refused = |e: String| StreamError::new("refused", e);
        let mut url = Url::parse(url).map_err(|e| refused(e.to_string()))?;
        let mut hosts = allowed.to_vec();
        for _ in 0..=MAX_REDIRECTS {
            let client = plugins::fetch::pinned_client(&url, &hosts)
                .await
                .map_err(refused)?
                .connect_timeout(CONNECT_TIMEOUT)
                .build()
                .map_err(|e| StreamError::new("unreachable", e))?;
            let res = probe(&client, &url).await?;
            let header = |name| res.headers().get(name).and_then(|v| v.to_str().ok());
            if res.status().is_redirection() {
                let location = header(header::LOCATION).unwrap_or_default();
                (url, hosts) = redirect(&url, location, allowed).map_err(refused)?;
                continue;
            }
            check_status(&res)?;
            let mime = header(header::CONTENT_TYPE)
                .unwrap_or("application/octet-stream")
                .to_owned();
            if !is_media(&mime) {
                return Err(StreamError::new("not_media", mime));
            }
            return Ok(self.store(Stream { client, url, mime }).await);
        }
        Err(refused("trop de redirections".into()))
    }

    async fn close(&self, id: &str) {
        self.streams.write().await.remove(id);
    }
}

#[derive(Serialize)]
pub struct OpenedStream {
    id: String,
    url: String,
}

#[tauri::command]
pub async fn open_stream(
    app: tauri::AppHandle,
    player: tauri::State<'_, Player>,
    origin: Origin,
) -> Result<OpenedStream, StreamError> {
    let port = config::server_info()
        .ok_or_else(|| StreamError::new("server_down", ""))?
        .media_port;
    let id = match origin {
        Origin::Nas {
            source_id,
            media_id,
        } => player.open_nas(&source_id, &media_id).await,
        Origin::Plugin { plugin_id, url } => {
            let allowed = plugins::network_hosts(&app, &plugin_id)
                .map_err(|e| StreamError::new("refused", e))?;
            player.open_web(&url, &allowed).await
        }
    }?;
    let url = format!("http://127.0.0.1:{port}/player/streams/{id}");
    Ok(OpenedStream { id, url })
}

#[tauri::command]
pub async fn close_stream(player: tauri::State<'_, Player>, id: String) -> Result<(), ()> {
    player.close(&id).await;
    Ok(())
}

const FORWARDED: [header::HeaderName; 4] = [
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
];

/// Feeds the `<video>`, passing Range through: the webview seeks with it.
pub async fn serve(
    State(player): State<Player>,
    Path(id): Path<String>,
    request: HeaderMap,
) -> Response {
    let fail = |status: StatusCode, e: StreamError| (status, Json(e)).into_response();
    let Some(stream) = player.streams.read().await.get(&id).cloned() else {
        return fail(
            StatusCode::NOT_FOUND,
            StreamError::new("unknown_stream", ""),
        );
    };
    let mut upstream = stream.client.get(stream.url);
    if let Some(range) = request.get(header::RANGE) {
        upstream = upstream.header(header::RANGE, range.clone());
    }
    let res = match upstream.send().await {
        Ok(res) => res,
        Err(e) => {
            return fail(
                StatusCode::BAD_GATEWAY,
                StreamError::new("unreachable", e.without_url()),
            );
        }
    };
    let status = res.status();
    let mut headers = HeaderMap::new();
    for name in FORWARDED {
        if let Some(v) = res.headers().get(&name) {
            headers.insert(name, v.clone());
        }
    }
    // Some servers send octet-stream; the type known at opening lets WebKit pick a demuxer.
    let generic = headers
        .get(header::CONTENT_TYPE)
        .is_none_or(|v| v == "application/octet-stream");
    if generic && let Ok(v) = stream.mime.parse() {
        headers.insert(header::CONTENT_TYPE, v);
    }
    (status, headers, Body::new(reqwest::Body::from(res))).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{server::media_router, sources::tests::fake_nas};
    use axum::{Router, extract::Request};
    use tower::ServiceExt;

    async fn call(app: &Router, req: Request) -> (StatusCode, HeaderMap, Vec<u8>) {
        let (parts, body) = app.clone().oneshot(req).await.unwrap().into_parts();
        let bytes = axum::body::to_bytes(body, usize::MAX).await.unwrap();
        (parts.status, parts.headers, bytes.to_vec())
    }

    async fn add_source(app: &Router, address: &str) -> String {
        let req = Request::post("/sources")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::json!({ "address": address }).to_string(),
            ))
            .unwrap();
        let (status, _, body) = call(app, req).await;
        assert_eq!(status, StatusCode::CREATED);
        let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
        body["id"].as_str().unwrap().to_owned()
    }

    fn read(id: &str, range: Option<&str>) -> Request {
        let mut req = Request::get(format!("/player/streams/{id}"));
        if let Some(r) = range {
            req = req.header(header::RANGE, r);
        }
        req.body(Body::empty()).unwrap()
    }

    #[tokio::test]
    async fn feeds_a_nas_media_through_its_own_stream_until_closed() {
        let player = Player::default();
        let app = media_router(player.clone());
        let source = add_source(&app, &fake_nas().await).await;
        let id = player.open_nas(&source, "1").await.unwrap();
        assert_ne!(
            id,
            player.open_nas(&source, "1").await.unwrap(),
            "one stream per playback"
        );

        let (status, headers, body) = call(&app, read(&id, Some("bytes=2-5"))).await;
        assert_eq!(status, StatusCode::PARTIAL_CONTENT);
        assert_eq!(body, b"2345");
        assert_eq!(headers[header::CONTENT_RANGE], "bytes 2-5/20");
        assert_eq!(headers[header::CONTENT_TYPE], "video/x-matroska");

        let (status, _, body) = call(&app, read(&id, None)).await;
        assert_eq!((status, body.len()), (StatusCode::OK, 20));

        player.close(&id).await;
        let (status, _, _) = call(&app, read(&id, None)).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn opens_only_what_a_catalog_lists_and_the_nas_still_has() {
        let player = Player::default();
        let app = media_router(player.clone());
        let source = add_source(&app, &fake_nas().await).await;
        for (source, media, code) in [
            (source.as_str(), "nope", "unknown_media"),
            ("nope", "1", "unknown_source"),
            // in the catalog, but the fake NAS has no such file
            (source.as_str(), "64$2", "unavailable"),
        ] {
            let e = player.open_nas(source, media).await.unwrap_err();
            assert_eq!(e.error, code);
        }
        let remove = Request::delete(format!("/sources/{source}"))
            .body(Body::empty())
            .unwrap();
        assert_eq!(call(&app, remove).await.0, StatusCode::NO_CONTENT);
        let e = player.open_nas(&source, "1").await.unwrap_err();
        assert_eq!(e.error, "unknown_source");
        assert!(player.streams.read().await.is_empty());
    }

    #[tokio::test]
    async fn refuses_a_plugin_stream_outside_its_hosts_or_on_this_machine() {
        let player = Player::default();
        let allowed = ["example.com".to_owned(), "localhost".to_owned()];
        for url in [
            "not a url",
            "http://example.com/x.mp4",
            "file:///etc/passwd",
            "https://user:secret@example.com/x.mp4",
            "https://other.example.org/x.mp4",
            "https://127.0.0.1/x.mp4",
            "https://localhost/x.mp4",
        ] {
            let e = player.open_web(url, &allowed).await.unwrap_err();
            assert_eq!(e.error, "refused", "{url}");
        }
    }

    #[test]
    fn follows_redirects_only_inside_the_allowed_hosts() {
        let from = Url::parse("https://archive.org/download/a/a.mp4").unwrap();
        let allowed = ["archive.org".to_owned()];
        let go = |to: &str| redirect(&from, to, &allowed);

        let (url, hosts) = go("https://ia800.us.archive.org/0/a.mp4").unwrap();
        assert_eq!(url.as_str(), "https://ia800.us.archive.org/0/a.mp4");
        assert_eq!(hosts, ["ia800.us.archive.org"]);
        assert_eq!(
            go("/b.mp4").unwrap().0.as_str(),
            "https://archive.org/b.mp4"
        );
        for bad in [
            "https://evil.com/a.mp4",
            "https://evilarchive.org/a.mp4",
            "https://archive.org.evil.io/a.mp4",
            "http://127.0.0.1:8200/",
        ] {
            assert!(go(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_media_types_are_played() {
        for ok in ["video/mp4", "Audio/MPEG", "application/octet-stream"] {
            assert!(is_media(ok), "{ok}");
        }
        for bad in ["text/html; charset=utf-8", "application/json", ""] {
            assert!(!is_media(bad), "{bad:?}");
        }
    }

    #[test]
    fn reads_the_origins_the_webview_sends() {
        let parse = |v| serde_json::from_value::<Origin>(v).unwrap();
        assert!(matches!(
            parse(serde_json::json!({ "kind": "nas", "sourceId": "s", "mediaId": "m" })),
            Origin::Nas { .. }
        ));
        assert!(matches!(
            parse(serde_json::json!({ "kind": "plugin", "pluginId": "a.a", "url": "https://x" })),
            Origin::Plugin { .. }
        ));
    }

    /// Against the dev NAS: `just nas-up`, then `cargo test -- --ignored real_nas`.
    #[tokio::test]
    #[ignore]
    async fn real_nas() {
        let address = std::env::var("DOKKODI_TEST_NAS").unwrap_or_else(|_| "127.0.0.1:8200".into());
        let player = Player::default();
        let app = media_router(player.clone());
        let source = add_source(&app, &address).await;
        let list = Request::get(format!("/sources/{source}/media"))
            .body(Body::empty())
            .unwrap();
        let (_, _, body) = call(&app, list).await;
        let media: serde_json::Value = serde_json::from_slice(&body).unwrap();
        println!("{media:#}");
        let id = player
            .open_nas(&source, media[0]["id"].as_str().unwrap())
            .await
            .unwrap();
        let (status, _, body) = call(&app, read(&id, Some("bytes=0-99"))).await;
        assert_eq!((status, body.len()), (StatusCode::PARTIAL_CONTENT, 100));
    }

    /// Needs internet: `cargo test -- --ignored real_web_stream`. archive.org redirects its downloads.
    #[tokio::test]
    #[ignore]
    async fn real_web_stream() {
        let player = Player::default();
        let app = media_router(player.clone());
        let id = player
            .open_web(
                "https://archive.org/download/Sintel/sintel-2048-stereo_512kb.mp4",
                &["archive.org".to_owned()],
            )
            .await
            .unwrap();
        let (status, headers, body) = call(&app, read(&id, Some("bytes=0-99"))).await;
        assert_eq!((status, body.len()), (StatusCode::PARTIAL_CONTENT, 100));
        assert_eq!(headers[header::CONTENT_TYPE], "video/mp4");
    }
}
