use std::sync::OnceLock;

const DEFAULT_API_PORT: u16 = 4242;

/// Ports the frontend needs: the pairing API (LAN) and the media server (loopback, random port).
#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub api_port: u16,
    pub media_port: u16,
}

static INFO: OnceLock<ServerInfo> = OnceLock::new();

pub fn api_port() -> u16 {
    std::env::var("DOKKODI_API_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_API_PORT)
}

pub fn set_info(info: ServerInfo) {
    let _ = INFO.set(info);
}

#[tauri::command]
pub fn server_info() -> Option<ServerInfo> {
    INFO.get().copied()
}

/// Dev only: the packaged app has no desktop/.env and falls back to the defaults.
pub fn load_dotenv() {
    #[cfg(debug_assertions)]
    let _ = dotenvy::from_path(concat!(env!("CARGO_MANIFEST_DIR"), "/../.env"));
}
