mod plugins;
mod api;
mod core;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_app| {
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_server().await {
                    eprintln!("Failed to start server: {}", e);
                }
            });
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            plugins::list_plugins,
            plugins::install_plugin,
            plugins::uninstall_plugin,
            plugins::list_catalog,
            plugins::sync_grants,
            plugins::plugin_fetch
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
