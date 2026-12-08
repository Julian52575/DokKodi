use std::path::PathBuf;

use axum::{
    extract::{Path, Request},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use tower::ServiceExt;
use tower_http::services::ServeFile;

/// Hardcoded until the NAS sources exist: id, title, path under nas/assets.
const CATALOG: &[(&str, &str, &str)] = &[
    ("gumball-1", "Gumball 1", "video/mkv/gumball_1.mkv"),
    ("gumball-2", "Gumball 2", "video/mkv/gumball_2.mkv"),
    ("gumball-3", "Gumball 3", "video/mkv/gumball_3.mkv"),
    ("mrbeast-games", "MrBeast Games", "video/webm/mrbeast_games.webm"),
    ("mrbeast-games-fr-vtt", "MrBeast Games (sous-titres FR)", "subtitle/vtt/mrbeast_games.fr.vtt"),
];

fn root() -> PathBuf {
    std::env::var_os("DOKKODI_MEDIA_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../nas/assets")))
}

/// Only catalog ids map to files, so a request can never name an arbitrary path.
pub fn resolve(id: &str) -> Option<PathBuf> {
    CATALOG.iter().find(|(i, _, _)| *i == id).map(|(_, _, p)| root().join(p))
}

#[derive(Serialize)]
pub struct MediaEntry {
    id: &'static str,
    title: &'static str,
}

pub async fn list() -> Json<Vec<MediaEntry>> {
    Json(CATALOG.iter().map(|(id, title, _)| MediaEntry { id, title }).collect())
}

/// Raw bytes with Range support: the webview's GStreamer does the demuxing and decoding.
pub async fn serve(Path(id): Path<String>, req: Request) -> Response {
    let Some(path) = resolve(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match ServeFile::new(path).oneshot(req).await {
        Ok(res) => res.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::header, routing::get, Router};

    fn app() -> Router {
        Router::new().route("/media/{id}", get(serve))
    }

    #[test]
    fn unknown_ids_and_paths_do_not_resolve() {
        assert!(resolve("gumball-1").is_some());
        assert!(resolve("nope").is_none());
        assert!(resolve("../../etc/passwd").is_none());
    }

    #[tokio::test]
    async fn serves_a_byte_range() {
        let req = Request::get("/media/gumball-1").header(header::RANGE, "bytes=0-99").body(Body::empty()).unwrap();
        let res = app().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res.headers()[header::CONTENT_LENGTH], "100");
        assert_eq!(res.headers()[header::CONTENT_TYPE], "video/x-matroska");
    }

    #[tokio::test]
    async fn unknown_id_is_404() {
        let req = Request::get("/media/nope").body(Body::empty()).unwrap();
        assert_eq!(app().oneshot(req).await.unwrap().status(), StatusCode::NOT_FOUND);
    }
}
