# Échec du build : `glob pattern plugins/**/* path not found`

**Erreur :** `cargo build`, `cargo clippy` ou `tauri dev` s'arrête dans
`tauri-build` avec :

```
glob pattern plugins/**/* path not found or didn't match any files.
```

**Cause :** `bundle.resources` dans `desktop/src-tauri/tauri.conf.json`
listait `plugins/**/*`, un dossier qui n'existe pas dans `src-tauri/`. Tauri
résout chaque glob de ressource au build et échoue quand il ne trouve rien.

**Solution :** les plugins ne sont pas embarqués dans l'app : l'utilisateur
installe des fichiers `.epkg`, décompressés dans le dossier de données de
l'app (`<app_data_dir>/plugins`). L'entrée `resources` a été supprimée. Ne la
remettez que si l'app livre des plugins par défaut, et créez alors d'abord
`src-tauri/plugins/`.
