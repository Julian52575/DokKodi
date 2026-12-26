# DokKodi desktop

Application Tauri 2 : frontend React + Vite + Tailwind dans `src/`, backend
Rust dans `src-tauri/`. Depuis la racine du dépôt, dans le shell Nix :

```bash
just desktop-dev     # lancer avec rechargement à chaud
just desktop-build   # construire les installeurs
just desktop-check   # lint, vérification des types, cargo fmt/clippy/test
```

Éditeur recommandé : [VS Code](https://code.visualstudio.com/) +
[Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
[rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
