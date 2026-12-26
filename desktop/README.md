# DokKodi desktop

Application Tauri 2 : interface React + Vite + Tailwind dans `src/`, cœur Rust
dans `src-tauri/`. Depuis la racine du dépôt, dans le shell Nix :

```bash
just desktop-dev     # lancer avec rechargement à chaud
just desktop-build   # construire les installateurs
just desktop-check   # lint, vérification des types, cargo fmt/clippy/test
```

L'application lance deux serveurs HTTP : l'API d'appairage pour l'app mobile,
et un serveur de médias en loopback qui diffuse les fichiers des sources NAS
ajoutées par l'utilisateur. Leurs routes et leurs erreurs sont décrites dans
[docs/desktop/http-api.md](../docs/desktop/http-api.md).

Éditeur conseillé : [VS Code](https://code.visualstudio.com/) +
[Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
[rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
