mod store;

use std::path::{Path, PathBuf};

use serde_json::Value;
use tauri::Manager;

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
