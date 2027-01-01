# DokKodi desktop

Le media center desktop : une application [Tauri 2](https://tauri.app/) avec
une interface React (`src/`) et un cœur Rust (`src-tauri/`). Depuis la racine
du dépôt, dans le shell Nix :

```bash
just desktop-dev     # lancer avec rechargement à chaud
just desktop-build   # construire les installateurs
just desktop-screenshot home.png   # lancer sans écran et capturer la page
just desktop-check   # lint, vérification des types, cargo fmt/clippy/test
```

## Vue d'ensemble

```mermaid
flowchart TB
    subgraph page["Page web : src/ (dans un processus enfant WebKit)"]
        ui["Interface React"]
        workers["Plugins<br/>un Web Worker chacun"]
        video["Lecteur &lt;video&gt;"]
    end

    subgraph core["Cœur Rust : src-tauri/"]
        cmds["Commandes Tauri<br/>et plugin HTTP"]
        player["Lecteur : un flux<br/>par lecture"]
        media["Serveur de médias<br/>127.0.0.1, port aléatoire"]
        api["API d'appairage<br/>0.0.0.0:4242"]
    end

    nas[("NAS<br/>serveur de médias DLNA")]
    web(["Sites déclarés<br/>par les plugins"])
    phone(["App mobile"])

    workers -- "requêtes, vérifiées<br/>par le broker" --> ui
    ui -- "invoke()" --> cmds
    video -- "HTTP + Range" --> media
    cmds -- "https" --> web
    cmds -- "ouvre, ferme" --> player
    media -- "lit le flux" --> player
    player -- "https + Range" --> web
    player -- "HTTP + Range" --> nas
    media -- "Browse UPnP" --> nas
    phone -- "réseau local" --> api
```

| Partie | Où | Rôle |
| ------ | -- | ---- |
| **Interface React** | `src/App.tsx`, `src/plugins/`, `src/components/` | Écran d'accueil, sources, gestionnaire de plugins, QR code d'appairage. |
| **Plugins** | `src/plugins/` (broker), `src-tauri/src/plugins/` (store) | JavaScript tiers, chacun dans son propre Web Worker, qui n'agit qu'à travers les contrôles de permissions du broker. Voir [docs/plugins](../docs/plugins/README.md). |
| **Lecteur vidéo** | `src/player/` | La section *Vidéos* : l'utilisateur ajoute l'adresse d'un NAS, voit si elle est acceptée ou pourquoi elle est refusée, et choisit un média dans son catalogue. `MediaPlayer` garde le `<video>` en accord avec le service de lecture. Les adresses sont gardées dans `localStorage` et rajoutées au démarrage. |
| **Service de lecture** | `src/plugins/services.ts` | Interface `PlayerService` : ce qui est lu, commandé par l'app et par les plugins. `NowPlaying` affiche l'unique `<video>` de l'app. |
| **Lecteur Rust** | `src-tauri/src/player.rs` | Ouvre et vérifie l'origine de chaque lecture (NAS ou plugin), puis en fait un flux local dédié, le seul que lit `<video>`. |
| **Commandes Tauri** | `src-tauri/src/plugins.rs`, `src-tauri/src/api/config.rs` | Fonctions Rust que l'interface appelle avec `invoke` ([comment](https://tauri.app/develop/calling-rust/)). |
| **Serveur de médias** | `src-tauri/src/api/sources/` | Vérifie les sources de médias ajoutées par l'utilisateur (serveurs DLNA/UPnP, comme un NAS), parcourt leur catalogue et sert les flux du lecteur avec prise en charge de `Range`. En loopback uniquement. La webview lit depuis lui car WebKitGTK ne lit pas les URL `asset://`. |
| **API d'appairage** | `src-tauri/src/api/`, `src-tauri/src/core/pairing/` | Permet à l'app mobile de trouver le desktop et de s'y appairer par QR code. Ouverte au réseau local, sans jeton. |
| **Garde-fou** | `src-tauri/src/webview_guard.rs` | Quitte l'app aussitôt si le processus de la page web meurt, au lieu de laisser une fenêtre blanche. Linux uniquement pour l'instant. |

Les serveurs ne font que livrer des octets : la lecture du MKV ou du WebM et
leur décodage se font dans la webview, via GStreamer sous Linux.

## Configuration : `desktop/.env`

Copier `.env.example` vers `.env`. Il n'est lu que par les builds de dev ; les
apps construites utilisent les valeurs par défaut.

| Variable | Défaut | Rôle |
| -------- | ------ | ---- |
| `DOKKODI_API_PORT` | `4242` | Port de l'API d'appairage. |
| `DOKKODI_CORE_DUMP_LIMIT` | `1` (pas de dump) | Taille des core dumps ; mettre `unlimited` pour déboguer un crash. |

## Logs

- **Terminal** : seulement les deux lignes de démarrage, avec les ports :

  ```
  DokKodi media server listening on http://127.0.0.1:41094/sources
  DokKodi API listening on 0.0.0.0:4242
  ```

- **Dossier de logs** (`~/.local/share/com.antoine.desktop/logs/` sous
  Linux) : `http.log`, une ligne JSON par requête avec les noms de champs
  OpenTelemetry (`http.request.method`, `url.path`,
  `http.response.status_code`, …), plus les erreurs des serveurs. 5 fichiers de
  10 Mo au plus ; le plus ancien est écrasé. `RUST_LOG=debug` rend les logs
  plus détaillés.

Les routes du serveur de médias, ses codes d'erreur et un exemple `curl` sont
dans [docs/desktop/http-api.md](../docs/desktop/http-api.md), avec l'API
d'appairage.

## Bon à savoir

- **WSL** : `nix develop` fait rendre la webview par Mesa sur le CPU, car WSL
  n'a pas de périphérique GPU ; voir
  [wsl-egl.md](../docs/troubleshooting/desktop/wsl-egl.md).
- **Vidéo sous Linux** : il faut les plugins GStreamer (base, good, bad,
  libav). Le shell Nix les fournit ; sans eux, `<video>` ne lit rien.
- **NAS de dev** : `just nas-up` lance un serveur DLNA sur
  `http://127.0.0.1:8200`, l'adresse que propose le lecteur ; voir
  [nas/README.md](../nas/README.md).
- **Capture sans écran** : `just desktop-screenshot` lance l'app, clique et
  enregistre un PNG, par exemple pour un agent ; voir
  [headless-screenshot.md](../docs/desktop/headless-screenshot.md).
- **Éditeur** : [VS Code](https://code.visualstudio.com/) +
  [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
  [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
