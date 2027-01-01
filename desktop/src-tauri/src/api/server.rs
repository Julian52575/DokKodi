use axum::{
    Router,
    http::{HeaderValue, Method, header},
    middleware,
    routing::{delete, get, post},
};
use tokio::net::TcpListener;
use tower_http::cors::{AllowOrigin, CorsLayer};

use super::sources;
use crate::{
    core::pairing::service::PairingService,
    player::{self, Player},
};

type BoxError = Box<dyn std::error::Error + Send + Sync>;

/// The webview's origin: Vite in dev, tauri://localhost (macOS/Linux) or http://tauri.localhost (Windows) once built.
fn origin_allowed(origin: &HeaderValue) -> bool {
    let Ok(o) = origin.to_str() else { return false };
    matches!(
        o,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || ["http://localhost:", "http://127.0.0.1:"].iter().any(|p| {
        o.strip_prefix(p)
            .is_some_and(|port| port.parse::<u16>().is_ok())
    })
}

fn cors() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|o, _| origin_allowed(o)))
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::RANGE])
}

fn api_router() -> Router {
    Router::new()
        .route("/api/v1/health", get(super::routes::health::health))
        .route(
            "/api/v1/pairing/session",
            post(super::routes::pairing::create_session),
        )
        .route(
            "/api/v1/pairing/confirm",
            post(super::routes::pairing::confirm_session),
        )
        .layer(cors())
        .layer(middleware::from_fn_with_state(
            "api",
            super::logging::log_request,
        ))
        .with_state(PairingService::new())
}

/// Pairing API, on every interface so the phone can reach it.
pub async fn start_api(port: u16) -> Result<(), BoxError> {
    let listener = TcpListener::bind(("0.0.0.0", port)).await?;
    tracing::info!(
        server.name = "api",
        server.port = port,
        "DokKodi API listening on 0.0.0.0:{port}"
    );
    axum::serve(listener, api_router()).await?;
    Ok(())
}

/// Media sources and the player's streams, on loopback only: the player runs on this machine, the LAN never sees them.
/// Bound synchronously so the port is known before the frontend asks for it.
pub fn bind_media() -> std::io::Result<std::net::TcpListener> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

pub fn media_router(player: Player) -> Router {
    Router::new()
        .route("/sources", get(sources::list).post(sources::add))
        .route("/sources/{id}", delete(sources::remove))
        .route("/sources/{id}/media", get(sources::media))
        .route(
            "/sources/{id}/media/{item}/captions",
            get(sources::captions),
        )
        .route("/player/streams/{id}", get(player::serve))
        .layer(cors())
        .layer(middleware::from_fn_with_state(
            "media",
            super::logging::log_request,
        ))
        .with_state(player)
}

pub async fn start_media(listener: std::net::TcpListener, player: Player) -> Result<(), BoxError> {
    let listener = TcpListener::from_std(listener)?;
    let addr = listener.local_addr()?;
    tracing::info!(
        server.name = "media",
        server.port = addr.port(),
        "DokKodi media server listening on http://{addr}/sources"
    );
    axum::serve(listener, media_router(player)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Body,
        http::{HeaderMap, Request, StatusCode},
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    async fn call(
        app: &Router,
        method: &str,
        uri: &str,
        origin: &str,
        body: Value,
    ) -> (StatusCode, HeaderMap, Value) {
        let req = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::ORIGIN, origin)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let (parts, body) = app.clone().oneshot(req).await.unwrap().into_parts();
        let bytes = axum::body::to_bytes(body, usize::MAX).await.unwrap();
        let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (parts.status, parts.headers, json)
    }

    #[tokio::test]
    async fn pairs_once_per_token() {
        let app = api_router();
        let (status, _, qr) = call(
            &app,
            "POST",
            "/api/v1/pairing/session",
            "tauri://localhost",
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            (&qr["type"], &qr["version"]),
            (&json!("epikodi_pairing"), &json!(1))
        );

        let confirm = |token: Value| {
            let app = app.clone();
            async move {
                call(
                    &app,
                    "POST",
                    "/api/v1/pairing/confirm",
                    "",
                    json!({ "token": token }),
                )
                .await
            }
        };
        assert_eq!(confirm(json!("guess")).await.0, StatusCode::UNAUTHORIZED);
        let (status, _, body) = confirm(qr["token"].clone()).await;
        assert_eq!((status, &body["success"]), (StatusCode::OK, &json!(true)));
        assert_ne!(body["access_token"], qr["token"]);
        assert_eq!(
            confirm(qr["token"].clone()).await.0,
            StatusCode::UNAUTHORIZED,
            "a token works once"
        );
    }

    #[tokio::test]
    async fn reports_its_health() {
        let (status, _, body) = call(&api_router(), "GET", "/api/v1/health", "", Value::Null).await;
        assert_eq!((status, &body["status"]), (StatusCode::OK, &json!("ok")));
    }

    /// Without this header the webview refuses the video, which is loaded with `crossorigin`.
    #[tokio::test]
    async fn only_the_webview_may_read_the_media_server() {
        for (origin, allowed) in [("tauri://localhost", true), ("http://evil.com", false)] {
            let (status, headers, _) = call(
                &media_router(Player::default()),
                "GET",
                "/sources",
                origin,
                Value::Null,
            )
            .await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(
                headers.contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN),
                allowed,
                "{origin}"
            );
        }
    }

    #[test]
    fn allows_only_the_webview_origins() {
        for ok in [
            "tauri://localhost",
            "http://tauri.localhost",
            "http://localhost:1420",
            "http://127.0.0.1:1420",
        ] {
            assert!(origin_allowed(&HeaderValue::from_static(ok)), "{ok}");
        }
        for bad in [
            "http://evil.com",
            "http://127.0.0.1.evil.com:80",
            "http://localhost:abc",
            "null",
        ] {
            assert!(!origin_allowed(&HeaderValue::from_static(bad)), "{bad}");
        }
    }
}
