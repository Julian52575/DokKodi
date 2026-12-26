//! Media sources the user added (DLNA servers for now): checked when added, browsed for a catalog,
//! and proxied so the webview plays from loopback with Range support.

pub mod dlna;

use std::sync::Arc;

use axum::{
    Json,
    body::Body,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

/// Codes the UI maps to its own messages; `detail` is the technical cause, for the curious.
#[derive(Debug)]
pub enum SourceError {
    InvalidAddress(String),
    UnsupportedProtocol(String),
    Unreachable(String),
    NotUpnp(String),
    NotMediaServer(String),
    NoContentDirectory,
    BrowseFailed(String),
    AlreadyAdded,
    UnknownSource,
    UnknownMedia,
}

impl SourceError {
    fn parts(&self) -> (StatusCode, &'static str, String) {
        use SourceError::*;
        match self {
            InvalidAddress(d) => (StatusCode::BAD_REQUEST, "invalid_address", d.clone()),
            UnsupportedProtocol(p) => (StatusCode::BAD_REQUEST, "unsupported_protocol", p.clone()),
            Unreachable(d) => (StatusCode::BAD_GATEWAY, "unreachable", d.clone()),
            NotUpnp(d) => (StatusCode::UNPROCESSABLE_ENTITY, "not_upnp", d.clone()),
            NotMediaServer(kind) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "not_media_server",
                kind.clone(),
            ),
            NoContentDirectory => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "no_content_directory",
                String::new(),
            ),
            BrowseFailed(d) => (StatusCode::BAD_GATEWAY, "browse_failed", d.clone()),
            AlreadyAdded => (StatusCode::CONFLICT, "already_added", String::new()),
            UnknownSource => (StatusCode::NOT_FOUND, "unknown_source", String::new()),
            UnknownMedia => (StatusCode::NOT_FOUND, "unknown_media", String::new()),
        }
    }
}

impl IntoResponse for SourceError {
    fn into_response(self) -> Response {
        let (status, error, detail) = self.parts();
        (
            status,
            Json(serde_json::json!({ "error": error, "detail": detail })),
        )
            .into_response()
    }
}

struct Source {
    id: String,
    name: String,
    address: String,
    server: dlna::Server,
    /// Only URLs from the server's own catalog are proxied, so a request can never name an arbitrary URL.
    catalog: Vec<dlna::Item>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    id: String,
    name: String,
    address: String,
    kind: &'static str,
    media_count: usize,
}

impl From<&Source> for SourceInfo {
    fn from(s: &Source) -> Self {
        Self {
            id: s.id.clone(),
            name: s.name.clone(),
            address: s.address.clone(),
            kind: "dlna",
            media_count: s.catalog.len(),
        }
    }
}

#[derive(Serialize)]
pub struct MediaEntry {
    id: String,
    title: String,
    kind: &'static str,
    mime: String,
}

impl From<&dlna::Item> for MediaEntry {
    fn from(i: &dlna::Item) -> Self {
        Self {
            id: i.id.clone(),
            title: i.title.clone(),
            kind: i.kind,
            mime: i.mime.clone(),
        }
    }
}

/// In memory: the UI keeps the addresses and adds them again at startup.
#[derive(Clone)]
pub struct Sources {
    http: Client,
    list: Arc<RwLock<Vec<Source>>>,
}

impl Default for Sources {
    fn default() -> Self {
        Self {
            http: dlna::client(),
            list: Arc::default(),
        }
    }
}

#[derive(Deserialize)]
pub struct NewSource {
    address: String,
}

pub async fn list(State(s): State<Sources>) -> Json<Vec<SourceInfo>> {
    Json(s.list.read().await.iter().map(SourceInfo::from).collect())
}

/// The whole check runs before anything is stored: address, device description, then a full Browse.
pub async fn add(
    State(s): State<Sources>,
    Json(body): Json<NewSource>,
) -> Result<(StatusCode, Json<SourceInfo>), SourceError> {
    let url = dlna::parse_address(&body.address)?;
    let server = dlna::discover(&s.http, &url).await?;
    if s.list
        .read()
        .await
        .iter()
        .any(|x| x.server.control_url == server.control_url)
    {
        return Err(SourceError::AlreadyAdded);
    }
    let catalog = dlna::catalog(&s.http, &server).await?;
    let name = if server.name.is_empty() {
        url.host_str().unwrap_or_default().to_owned()
    } else {
        server.name.clone()
    };
    let source = Source {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        address: body.address.trim().to_owned(),
        server,
        catalog,
    };
    let info = SourceInfo::from(&source);
    let mut list = s.list.write().await;
    // Another add of the same server may have finished during the Browse.
    if list
        .iter()
        .any(|x| x.server.control_url == source.server.control_url)
    {
        return Err(SourceError::AlreadyAdded);
    }
    list.push(source);
    Ok((StatusCode::CREATED, Json(info)))
}

pub async fn remove(
    State(s): State<Sources>,
    Path(id): Path<String>,
) -> Result<StatusCode, SourceError> {
    let mut list = s.list.write().await;
    let before = list.len();
    list.retain(|x| x.id != id);
    if list.len() == before {
        Err(SourceError::UnknownSource)
    } else {
        Ok(StatusCode::NO_CONTENT)
    }
}

/// Browses again, so files added on the NAS since show up.
pub async fn media(
    State(s): State<Sources>,
    Path(id): Path<String>,
) -> Result<Json<Vec<MediaEntry>>, SourceError> {
    let server = s
        .list
        .read()
        .await
        .iter()
        .find(|x| x.id == id)
        .map(|x| x.server.clone())
        .ok_or(SourceError::UnknownSource)?;
    let catalog = dlna::catalog(&s.http, &server).await?;
    let entries = catalog.iter().map(MediaEntry::from).collect();
    if let Some(src) = s.list.write().await.iter_mut().find(|x| x.id == id) {
        src.catalog = catalog;
    }
    Ok(Json(entries))
}

const FORWARDED: [header::HeaderName; 4] = [
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
];

/// Streams the file from the NAS, passing Range through: the webview's GStreamer seeks with it.
pub async fn serve(
    State(s): State<Sources>,
    Path((id, item)): Path<(String, String)>,
    req: Request,
) -> Result<Response, SourceError> {
    let found = {
        let list = s.list.read().await;
        let src = list
            .iter()
            .find(|x| x.id == id)
            .ok_or(SourceError::UnknownSource)?;
        src.catalog
            .iter()
            .find(|i| i.id == item)
            .map(|i| (i.url.clone(), i.mime.clone()))
            .ok_or(SourceError::UnknownMedia)?
    };
    let (url, mime) = found;
    let mut upstream = s.http.get(url);
    if let Some(range) = req.headers().get(header::RANGE) {
        upstream = upstream.header(header::RANGE, range.clone());
    }
    let res = upstream
        .send()
        .await
        .map_err(|e| SourceError::Unreachable(e.to_string()))?;
    let status = StatusCode::from_u16(res.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut headers = HeaderMap::new();
    for name in FORWARDED {
        if let Some(v) = res.headers().get(&name) {
            headers.insert(name, v.clone());
        }
    }
    // Some servers send octet-stream; the catalog's DLNA type lets WebKit pick a demuxer.
    let generic = headers
        .get(header::CONTENT_TYPE)
        .is_none_or(|v| v == "application/octet-stream");
    if generic && let Ok(v) = mime.parse() {
        headers.insert(header::CONTENT_TYPE, v);
    }
    Ok((status, headers, Body::from_stream(res.bytes_stream())).into_response())
}

#[cfg(test)]
mod tests {
    use super::{dlna::tests::fixtures, *};
    use axum::{
        Router,
        routing::{get, post},
    };
    use tower::ServiceExt;

    const VIDEO: &[u8] = b"0123456789abcdefghij";

    /// A minimal DLNA server: description, a two-level Browse, and one file with Range support.
    async fn fake_nas() -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let b = base.clone();
        let app = Router::new()
            .route("/rootDesc.xml", get(|| async { fixtures::description("/ctl/ContentDir") }))
            .route(
                "/ctl/ContentDir",
                post(move |body: String| {
                    let didl = if body.contains("<ObjectID>0</ObjectID>") {
                        fixtures::didl_root()
                    } else {
                        fixtures::didl_folder(&b)
                    };
                    let escaped = didl.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
                    async move {
                        format!(
                            r#"<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>{escaped}</Result><NumberReturned>3</NumberReturned><TotalMatches>3</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>"#
                        )
                    }
                }),
            )
            .route_service("/MediaItems/1.mkv", tower_http::services::ServeFile::new(write_video()))
            .route("/not-upnp", get(|| async { "<html><body>router</body></html>" }));
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        base
    }

    fn write_video() -> std::path::PathBuf {
        // One file per fake NAS: tests run in parallel, and a write truncates the file another one reads.
        let p = std::env::temp_dir().join(format!("dokkodi-fake-nas-{}.mkv", uuid::Uuid::new_v4()));
        std::fs::write(&p, VIDEO).unwrap();
        p
    }

    fn app() -> Router {
        Router::new()
            .route("/sources", get(list).post(add))
            .route("/sources/{id}", axum::routing::delete(remove))
            .route("/sources/{id}/media", get(media))
            .route("/sources/{id}/media/{item}", get(serve))
            .with_state(Sources::default())
    }

    async fn call(app: &Router, req: Request) -> (StatusCode, HeaderMap, Vec<u8>) {
        let res = app.clone().oneshot(req).await.unwrap();
        let (parts, body) = res.into_parts();
        (
            parts.status,
            parts.headers,
            axum::body::to_bytes(body, usize::MAX)
                .await
                .unwrap()
                .to_vec(),
        )
    }

    fn post_source(address: &str) -> Request {
        Request::post("/sources")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::json!({ "address": address }).to_string(),
            ))
            .unwrap()
    }

    fn json(b: &[u8]) -> serde_json::Value {
        serde_json::from_slice(b).unwrap()
    }

    #[tokio::test]
    async fn adds_a_nas_lists_its_media_and_serves_a_range() {
        let nas = fake_nas().await;
        let app = app();

        let (status, _, body) = call(&app, post_source(nas.trim_start_matches("http://"))).await;
        assert_eq!(
            status,
            StatusCode::CREATED,
            "{}",
            String::from_utf8_lossy(&body)
        );
        let source = json(&body);
        assert_eq!(source["name"], "DokKodi NAS");
        assert_eq!(
            source["mediaCount"], 2,
            "the same file under two folders counts once"
        );
        let id = source["id"].as_str().unwrap();

        let (status, _, body) = call(
            &app,
            Request::get(format!("/sources/{id}/media"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let titles: Vec<_> = json(&body)
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["title"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(titles, ["Gumball 1", "MrBeast Games"]);

        let req = Request::get(format!("/sources/{id}/media/1"))
            .header(header::RANGE, "bytes=2-5")
            .body(Body::empty())
            .unwrap();
        let (status, headers, body) = call(&app, req).await;
        assert_eq!(status, StatusCode::PARTIAL_CONTENT);
        assert_eq!(body, b"2345");
        assert_eq!(headers[header::CONTENT_RANGE], "bytes 2-5/20");
        assert_eq!(headers[header::CONTENT_TYPE], "video/x-matroska");

        let (status, _, body) = call(&app, post_source(&nas)).await;
        assert_eq!(
            (status, json(&body)["error"].clone()),
            (StatusCode::CONFLICT, "already_added".into())
        );
    }

    #[tokio::test]
    async fn explains_why_a_source_is_refused() {
        let nas = fake_nas().await;
        let app = app();
        for (address, code) in [
            ("smb://localhost:1445/assets", "unsupported_protocol"),
            ("", "invalid_address"),
            ("127.0.0.1:1", "unreachable"),
            (&format!("{nas}/not-upnp"), "not_upnp"),
        ] {
            let (_, _, body) = call(&app, post_source(address)).await;
            assert_eq!(json(&body)["error"], code, "{address}");
        }
        let (_, _, body) = call(&app, Request::get("/sources").body(Body::empty()).unwrap()).await;
        assert_eq!(
            json(&body),
            serde_json::json!([]),
            "refused sources are not stored"
        );
    }

    #[tokio::test]
    async fn only_catalog_items_are_served() {
        let nas = fake_nas().await;
        let app = app();
        let (_, _, body) = call(&app, post_source(&nas)).await;
        let id = json(&body)["id"].as_str().unwrap().to_owned();
        for uri in [
            format!("/sources/{id}/media/nope"),
            "/sources/nope/media/1".to_owned(),
        ] {
            let (status, _, _) = call(&app, Request::get(&uri).body(Body::empty()).unwrap()).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{uri}");
        }
        let (status, _, _) = call(
            &app,
            Request::delete(format!("/sources/{id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        let (status, _, _) = call(
            &app,
            Request::get(format!("/sources/{id}/media/1"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    /// Against the dev NAS: `just nas-up`, then `cargo test -- --ignored real_nas`.
    #[tokio::test]
    #[ignore]
    async fn real_nas() {
        let address = std::env::var("DOKKODI_TEST_NAS").unwrap_or_else(|_| "127.0.0.1:8200".into());
        let app = app();
        let (status, _, body) = call(&app, post_source(&address)).await;
        assert_eq!(
            status,
            StatusCode::CREATED,
            "{}",
            String::from_utf8_lossy(&body)
        );
        let id = json(&body)["id"].as_str().unwrap().to_owned();
        let (_, _, body) = call(
            &app,
            Request::get(format!("/sources/{id}/media"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        let media = json(&body);
        println!("{media:#}");
        let first = media[0]["id"].as_str().unwrap();
        let uri = format!("/sources/{id}/media/{}", urlencode(first));
        let (status, _, body) = call(
            &app,
            Request::get(uri)
                .header(header::RANGE, "bytes=0-99")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!((status, body.len()), (StatusCode::PARTIAL_CONTENT, 100));
    }

    fn urlencode(s: &str) -> String {
        s.bytes()
            .map(|b| {
                if b.is_ascii_alphanumeric() {
                    (b as char).to_string()
                } else {
                    format!("%{b:02X}")
                }
            })
            .collect()
    }
}
