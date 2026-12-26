//! The page runs in a separate web process on every platform. If that process dies (e.g. no EGL
//! display on Linux), the app would keep running with a blank window, so quit instead.
//! Detection is platform-specific; what to do about it is not.

use tauri::{AppHandle, Manager};

fn on_web_process_crash(app: &AppHandle, reason: &str) {
    eprintln!("The web page process stopped ({reason}); quitting.");
    app.exit(1);
}

/// A crashing web process first writes a core dump, and WebKit reports the crash only afterwards:
/// 30-40 s on WSL, where dumps go through /wsl-capture-crash. A soft core limit of 1 skips the
/// dump, even for a piped core_pattern, and the web processes inherit it. Call before any webview.
/// DOKKODI_CORE_DUMP_LIMIT (bytes, or "unlimited") overrides it to debug a crash.
#[cfg(target_os = "linux")]
pub fn set_core_dump_limit() {
    let wanted = match std::env::var("DOKKODI_CORE_DUMP_LIMIT")
        .ok()
        .as_deref()
        .map(str::trim)
    {
        None | Some("") => 1,
        Some("unlimited") => libc::RLIM_INFINITY,
        Some(v) => match v.parse() {
            Ok(n) => n,
            Err(_) => {
                eprintln!(
                    "DOKKODI_CORE_DUMP_LIMIT={v} is not a number of bytes; using 1 (no dump)."
                );
                1
            }
        },
    };
    let mut lim = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    // SAFETY: plain syscalls on a local struct.
    unsafe {
        if libc::getrlimit(libc::RLIMIT_CORE, &mut lim) == 0 {
            lim.rlim_cur = wanted.min(lim.rlim_max);
            libc::setrlimit(libc::RLIMIT_CORE, &lim);
        }
    }
}

#[cfg(not(target_os = "linux"))]
pub fn set_core_dump_limit() {}

pub fn exit_when_web_process_dies(app: &tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let handle = app.handle().clone();
    window.with_webview(move |webview| {
        watch(webview, move |reason| {
            on_web_process_crash(&handle, &reason)
        })
    })
}

#[cfg(target_os = "linux")]
fn watch(webview: tauri::webview::PlatformWebview, on_crash: impl Fn(String) + 'static) {
    use webkit2gtk::WebViewExt;
    webview
        .inner()
        .connect_web_process_terminated(move |_, reason| on_crash(format!("{reason:?}")));
}

// TODO: detect WebView2 `ProcessFailed` (Windows) and WKWebView's content-process termination (macOS) <JB 2026-12-08>
#[cfg(not(target_os = "linux"))]
fn watch(_webview: tauri::webview::PlatformWebview, _on_crash: impl Fn(String) + 'static) {}
