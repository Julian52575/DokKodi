mod api;
mod core;
mod plugins;
mod webview_guard;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    api::config::load_dotenv();
    webview_guard::set_core_dump_limit();
    tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;
            webview_guard::exit_when_web_process_dies(app)?;
            api::logging::init(&app.path().app_log_dir()?);
            let api_port = api::config::api_port();
            let media = api::server::bind_media()?;
            api::config::set_info(api::config::ServerInfo {
                api_port,
                media_port: media.local_addr()?.port(),
            });
            let pairing = core::pairing::service::PairingService::new();
            app.manage(pairing.clone());
            let (watched, screen) = (pairing.clone(), app.handle().clone());
            tauri::async_runtime::spawn(async move {
                use tauri::Emitter;
                loop {
                    watched.next_pairing().await;
                    if let Err(e) = screen.emit("device-paired", ()) {
                        tracing::warn!("pairing not shown on screen: {e}");
                    }
                }
            });
            let handle = app.handle().clone();
            let sink: api::routes::remote::CommandSink = std::sync::Arc::new(move |command| {
                use tauri::Emitter;
                if let Err(e) = handle.emit("remote-command", command) {
                    tracing::warn!("remote command not delivered: {e}");
                }
            });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::start_api(api_port, pairing, sink).await {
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
            api::config::server_info,
            api::routes::pairing::create_pairing_session
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
