mod api;
mod core;
mod plugins;
mod webview_guard;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    webview_guard::skip_core_dumps();
    tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;
            webview_guard::exit_when_web_process_dies(app)?;
            api::config::load_dotenv();
            api::logging::init(&app.path().app_log_dir()?);
            let api_port = api::config::api_port();
            let media = api::server::bind_media()?;
            api::config::set_info(api::config::ServerInfo {
                api_port,
                media_port: media.local_addr()?.port(),
            });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_api(api_port).await {
                    api::logging::server_stopped("api", &e);
                }
            });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_media(media).await {
                    api::logging::server_stopped("media", &e);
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
            plugins::plugin_fetch,
            api::config::server_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
