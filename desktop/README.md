# DokKodi desktop

The desktop media center: a [Tauri 2](https://tauri.app/) app with a React
interface (`src/`) and a Rust core (`src-tauri/`). From the repo root, in the
Nix shell:

```bash
just desktop-dev     # run with hot reload
just desktop-build   # build the installers
just desktop-check   # lint, type-check, cargo fmt/clippy/test
```

## How it fits together

```mermaid
flowchart TB
    subgraph page["Web page: src/ (runs in a WebKit child process)"]
        ui["React UI"]
        workers["Plugins<br/>one Web Worker each"]
        video["&lt;video&gt; player"]
    end

    subgraph core["Rust core: src-tauri/"]
        cmds["Tauri commands<br/>and HTTP plugin"]
        media["Media server<br/>127.0.0.1, random port"]
        api["Pairing API<br/>0.0.0.0:4242"]
    end

    nas[("Media files<br/>nas/assets")]
    web(["Websites the<br/>plugins declared"])
    phone(["Mobile app"])

    workers -- "requests, checked<br/>by the broker" --> ui
    ui -- "invoke()" --> cmds
    video -- "HTTP + Range" --> media
    cmds -- "https" --> web
    media --> nas
    phone -- "LAN" --> api
```

| Part | Where | What it does |
| ---- | ----- | ------------ |
| **React UI** | `src/App.tsx`, `src/plugins/`, `src/components/` | Home screen, sources, plugin manager, pairing QR code. |
| **Plugins** | `src/plugins/` (broker), `src-tauri/src/plugins/` (store) | Third-party JavaScript, each in its own Web Worker, acting only through the broker's permission checks. See [docs/plugins](../docs/plugins/README.md). |
| **Player** | `src/plugins/services.ts` | `PlayerService` interface used by the UI and plugins. For now an in-memory stand-in: it keeps the state but shows no video yet. |
| **Tauri commands** | `src-tauri/src/plugins.rs`, `src-tauri/src/api/config.rs` | Rust functions the UI calls with `invoke` ([how](https://tauri.app/develop/calling-rust/)). |
| **Media server** | `src-tauri/src/api/media.rs` | Serves the hardcoded media list (`GET /media`) and files (`GET /media/{id}`) with Range support. Loopback only. The webview plays from it because WebKitGTK cannot play `asset://` URLs. |
| **Pairing API** | `src-tauri/src/api/`, `src-tauri/src/core/pairing/` | Lets the mobile app find and pair with the desktop through a QR code. Open to the LAN, without a token. |
| **Crash guard** | `src-tauri/src/webview_guard.rs` | Quits the app at once if the web page process dies, instead of leaving a blank window. Linux only for now. |

The servers only deliver bytes: reading MKV or WebM and decoding them happens in
the webview, through GStreamer on Linux.

## Configuration: `desktop/.env`

Copy `.env.example` to `.env`. It is read by dev builds only; built apps use
the defaults.

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `DOKKODI_API_PORT` | `4242` | Port of the pairing API. |
| `DOKKODI_MEDIA_ROOT` | `nas/assets` | Folder the media server reads from. |
| `DOKKODI_CORE_DUMP_LIMIT` | `1` (no dump) | Core dump size; set `unlimited` to debug a crash. |

## Logs

- **Terminal:** only the two startup lines, with the ports:

  ```
  DokKodi media server listening on http://127.0.0.1:41094/media
  DokKodi API listening on 0.0.0.0:4242
  ```

- **Log folder** (`~/.local/share/com.antoine.desktop/logs/` on Linux):
  `http.log`, one JSON line per request with OpenTelemetry field names
  (`http.request.method`, `url.path`, `http.response.status_code`, …), plus
  server errors. 5 files of 10 MB at most; the oldest is overwritten.
  `RUST_LOG=debug` makes it more verbose.

Try the media server by hand (use the port from the terminal):

```bash
curl http://127.0.0.1:<port>/media
```

## Good to know

- **WSL:** `nix develop` makes the webview render with Mesa on the CPU, as WSL
  has no GPU device; see
  [wsl-egl.md](../docs/troubleshooting/desktop/wsl-egl.md).
- **Video on Linux** needs the GStreamer plugins (base, good, bad, libav).
  The Nix shell provides them; without them, `<video>` plays nothing.
- **Editor:** [VS Code](https://code.visualstudio.com/) +
  [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
  [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
