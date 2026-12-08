# DokKodi desktop

Tauri 2 app: React + Vite + Tailwind frontend in `src/`, Rust backend in
`src-tauri/`. From the repo root, in the Nix shell:

```bash
just desktop-dev     # run with hot reload
just desktop-build   # build the installers
just desktop-check   # lint, type-check, cargo fmt/clippy/test
```

The app runs two HTTP servers: the pairing API for the mobile app and a
loopback media server that streams files from the NAS sources the user adds.
Their routes and errors are in [docs/desktop/http-api.md](../docs/desktop/http-api.md).

Recommended editor setup: [VS Code](https://code.visualstudio.com/) +
[Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
[rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
