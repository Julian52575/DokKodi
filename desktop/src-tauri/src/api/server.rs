use axum::{
    http::{header, HeaderValue, Method},
    routing::{get, post},
    Router,
};
use tokio::net::TcpListener;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::core::pairing::service::PairingService;

type BoxError = Box<dyn std::error::Error + Send + Sync>;

/// The webview's origin: Vite in dev, tauri://localhost (macOS/Linux) or http://tauri.localhost (Windows) once built.
fn origin_allowed(origin: &HeaderValue) -> bool {
    let Ok(o) = origin.to_str() else { return false };
    matches!(o, "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost")
        || ["http://localhost:", "http://127.0.0.1:"].iter().any(|p| o.strip_prefix(p).is_some_and(|port| port.parse::<u16>().is_ok()))
}

fn cors() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|o, _| origin_allowed(o)))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::RANGE])
}

/// Pairing API, on every interface so the phone can reach it.
pub async fn start_api(port: u16) -> Result<(), BoxError> {
    let app = Router::new()
        .route("/api/v1/health", get(super::routes::health::health))
        .route("/api/v1/pairing/session", post(super::routes::pairing::create_session))
        .route("/api/v1/pairing/confirm", post(super::routes::pairing::confirm_session))
        .layer(cors())
        .with_state(PairingService::new());

    let listener = TcpListener::bind(("0.0.0.0", port)).await?;
    println!("DokKodi API listening on 0.0.0.0:{port}");
    axum::serve(listener, app).await?;
    Ok(())
}

/// Media files, on loopback only: the player runs on this machine, the LAN never sees them.
/// Bound synchronously so the port is known before the frontend asks for it.
pub fn bind_media() -> std::io::Result<std::net::TcpListener> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

pub async fn start_media(listener: std::net::TcpListener) -> Result<(), BoxError> {
    let app = Router::new()
        .route("/media", get(super::media::list))
        .route("/media/{id}", get(super::media::serve))
        .layer(cors());
    let listener = TcpListener::from_std(listener)?;
    println!("DokKodi media server listening on http://{}/media", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::origin_allowed;
    use axum::http::HeaderValue;

    #[test]
    fn allows_only_the_webview_origins() {
        for ok in ["tauri://localhost", "http://tauri.localhost", "http://localhost:1420", "http://127.0.0.1:1420"] {
            assert!(origin_allowed(&HeaderValue::from_static(ok)), "{ok}");
        }
        for bad in ["http://evil.com", "http://127.0.0.1.evil.com:80", "http://localhost:abc", "null"] {
            assert!(!origin_allowed(&HeaderValue::from_static(bad)), "{bad}");
        }
    }
}
