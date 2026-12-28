use std::sync::Arc;

use axum::{
    Extension, Json,
    extract::State,
    http::{HeaderMap, StatusCode, header},
};
use serde::{Deserialize, Serialize};

use crate::core::pairing::service::PairingService;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RemoteCommand {
    Up,
    Down,
    Left,
    Right,
    Ok,
    Back,
}

/// Where accepted commands go: the webview in the app, a list in the tests.
pub type CommandSink = Arc<dyn Fn(RemoteCommand) + Send + Sync>;

#[derive(Deserialize)]
pub struct CommandRequest {
    command: RemoteCommand,
}

pub async fn command(
    State(pairing): State<PairingService>,
    Extension(sink): Extension<CommandSink>,
    headers: HeaderMap,
    Json(body): Json<CommandRequest>,
) -> StatusCode {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    match token {
        Some(t) if pairing.is_paired(t).await => {
            sink(body.command);
            StatusCode::NO_CONTENT
        }
        _ => StatusCode::UNAUTHORIZED,
    }
}
