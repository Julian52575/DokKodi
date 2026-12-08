# Build fails: `glob pattern plugins/**/* path not found`

## Symptom

`cargo build`, `cargo clippy` or `tauri dev` stops in `tauri-build` with:

```
glob pattern plugins/**/* path not found or didn't match any files.
```

## Cause

`bundle.resources` in `desktop/src-tauri/tauri.conf.json` listed
`plugins/**/*`, a folder that does not exist inside `src-tauri/`. Tauri
resolves every resource glob at build time and fails when it matches nothing.

## Fix

Plugins are not bundled with the app: users install `.epkg` files, which are
unzipped into the app data folder (`<app_data_dir>/plugins`). The `resources`
entry was removed. Only add it back if the app ships default plugins, and then
create `src-tauri/plugins/` first.
