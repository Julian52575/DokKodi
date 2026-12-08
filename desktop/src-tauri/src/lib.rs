mod plugins;
mod api;
mod core;
mod webview_guard;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    api::config::load_dotenv();
    webview_guard::set_core_dump_limit();
    tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;
            api::logging::init(&app.path().app_log_dir()?);
            webview_guard::exit_when_web_process_dies(app)?;
            let api_port = api::config::api_port();
            let media = api::server::bind_media()?;
            api::config::set_info(api::config::ServerInfo { api_port, media_port: media.local_addr()?.port() });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_api(api_port).await {
                    tracing::error!(server.name = "api", error.r#type = %e, "API server stopped: {e}");
                }
            });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_media(media).await {
                    tracing::error!(server.name = "media", error.r#type = %e, "Media server stopped: {e}");
                }
            });
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            plugins::list_plugins,
            plugins::install_plugin,
            plugins::uninstall_plugin,
            plugins::list_catalog,
            api::config::server_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
