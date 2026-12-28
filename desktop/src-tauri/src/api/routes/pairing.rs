use axum::{Json, extract::State};
use local_ip_address::local_ip;
use serde::Serialize;

use crate::core::pairing::service::{PairingService, SESSION_TTL};

#[derive(Serialize)]
pub struct PairingPayload {
    pub r#type: String,
    pub version: u8,
    pub host: String,
    pub port: u16,
    pub token: String,
    #[serde(rename = "expiresInMs")]
    pub expires_in_ms: u64,
}

/// A Tauri command and not an HTTP route: only the desktop's own screen may open a pairing,
/// otherwise anyone on the network could pair itself.
#[tauri::command]
pub async fn create_pairing_session(
    pairing: tauri::State<'_, PairingService>,
) -> Result<PairingPayload, ()> {
    Ok(new_session(&pairing).await)
}

pub async fn new_session(pairing: &PairingService) -> PairingPayload {
    let host = local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string());

    PairingPayload {
        r#type: "epikodi_pairing".into(),
        version: 1,
        host,
        port: crate::api::config::api_port(),
        token: pairing.create_session().await,
        expires_in_ms: SESSION_TTL.as_millis() as u64,
    }
}

#[derive(serde::Deserialize)]
pub struct ConfirmRequest {
    pub token: String,
}

#[derive(Serialize)]
pub struct ConfirmResponse {
    pub success: bool,
    pub access_token: String,
}

pub async fn confirm_session(
    State(pairing): State<PairingService>,
    Json(body): Json<ConfirmRequest>,
) -> Result<Json<ConfirmResponse>, axum::http::StatusCode> {
    if !pairing.validate_session(&body.token).await {
        return Err(axum::http::StatusCode::UNAUTHORIZED);
    }

    Ok(Json(ConfirmResponse {
        success: true,
        access_token: pairing.register_device().await,
    }))
}
