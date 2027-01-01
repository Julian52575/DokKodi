pub mod fetch;
mod grants;
mod net;
mod store;

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

use serde_json::Value;
use tauri::Manager;
// Reused from the HTTP plugin (already a dependency): no new crate, no Cargo.lock change.
use tauri_plugin_http::reqwest;

fn plugins_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("plugins");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
pub fn list_plugins(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
    store::list(&plugins_dir(&app)?)
}

#[tauri::command]
pub fn install_plugin(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    store::install_from_zip(Path::new(&path), &plugins_dir(&app)?)
}

#[tauri::command]
pub fn uninstall_plugin(app: tauri::AppHandle, id: String) -> Result<(), String> {
    store::uninstall(&plugins_dir(&app)?, &id)
}

/// Packages of a folder the user picked (a local catalog). Nothing is installed.
#[tauri::command]
pub fn list_catalog(dir: String) -> Result<Vec<Value>, String> {
    store::catalog(Path::new(&dir))
}

/// The webview tells Rust what the user currently accepts. Rust keeps only that (everything else
/// is forgotten) and enforces it on the network, whatever the JavaScript broker does.
#[tauri::command]
pub fn sync_grants(
    app: tauri::AppHandle,
    grants: HashMap<String, grants::Grant>,
) -> Result<(), String> {
    grants::sync(&plugins_dir(&app)?, &grants)
}

/// Hosts the user lets a plugin reach.
pub fn network_hosts(app: &tauri::AppHandle, id: &str) -> Result<Vec<String>, String> {
    grants::network_hosts(&plugins_dir(app)?, id)
}

/// THE network door of plugins (rules in `fetch.rs` and `net.rs`). `kind` is "text" (returns the
/// body) or "image" (returns a `data:` URI). Needs the `network` consent, kept on the Rust side.
#[tauri::command]
pub async fn plugin_fetch(
    app: tauri::AppHandle,
    id: String,
    url: String,
    kind: String,
) -> Result<String, String> {
    let allowed = network_hosts(&app, &id)?;
    match kind.as_str() {
        "text" => fetch::get(&url, &allowed, false, net::MAX_TEXT).await,
        "image" => fetch::get(&url, &allowed, true, net::MAX_IMAGE).await,
        _ => Err("type de requête inconnu".into()),
    }
}

async fn spawn_blocking<T: Send + 'static>(
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())
}
