use axum::{
    Router,
    http::{HeaderValue, Method, header},
    middleware,
    routing::{delete, get, post},
};
use tokio::net::TcpListener;
use tower_http::cors::{AllowOrigin, CorsLayer};

use super::sources;
use crate::core::pairing::service::PairingService;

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

/// Pairing API, on every interface so the phone can reach it.
pub async fn start_api(port: u16) -> Result<(), BoxError> {
    let app = Router::new()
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
        .with_state(PairingService::new());

    let listener = TcpListener::bind(("0.0.0.0", port)).await?;
    tracing::info!(
        server.name = "api",
        server.port = port,
        "DokKodi API listening on 0.0.0.0:{port}"
    );
    axum::serve(listener, app).await?;
    Ok(())
}

/// Media sources and their files, on loopback only: the player runs on this machine, the LAN never sees them.
/// Bound synchronously so the port is known before the frontend asks for it.
pub fn bind_media() -> std::io::Result<std::net::TcpListener> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

pub async fn start_media(listener: std::net::TcpListener) -> Result<(), BoxError> {
    let app = Router::new()
        .route("/sources", get(sources::list).post(sources::add))
        .route("/sources/{id}", delete(sources::remove))
        .route("/sources/{id}/media", get(sources::media))
        .route("/sources/{id}/media/{item}", get(sources::serve))
        .layer(cors())
        .layer(middleware::from_fn_with_state(
            "media",
            super::logging::log_request,
        ))
        .with_state(sources::Sources::default());
    let listener = TcpListener::from_std(listener)?;
    let addr = listener.local_addr()?;
    tracing::info!(
        server.name = "media",
        server.port = addr.port(),
        "DokKodi media server listening on http://{addr}/sources"
    );
    axum::serve(listener, app).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::origin_allowed;
    use axum::http::HeaderValue;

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
