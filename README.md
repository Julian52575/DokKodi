<!-- Le badge reste vide jusqu'à la fusion de la première PR Scorecard (voir openssf-scorecard.yml). -->
[![OpenSSF Scorecard](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJulian52575%2FDokKodi%2Fmain%2F.readme-badges%2Fscorecard-badge.json)](./.readme-badges/scorecard-results.json)

# DokKodi

## En bref

DokKodi est un media center. L'**app desktop** parcourt les serveurs de
médias de votre réseau (DLNA, comme un NAS) et lit leurs vidéos. L'**app
mobile** s'appaire avec elle sur le réseau local et sert de télécommande.

Tout reste sur votre réseau : pas de compte, pas de cloud. Les fonctions
supplémentaires arrivent sous forme de **plugins**, chacun isolé et limité à
ce qu'il déclare.

## Installation

Téléchargez l'installateur de votre plateforme depuis la
[dernière release](../../releases/latest) :

| Plateforme | Fichier |
| ---------- | ------- |
| Linux (Debian, Ubuntu) | `DokKodi-Desktop-linux-amd64.deb` |
| Windows | `DokKodi-Desktop-windows-x64.msi` |
| Android (télécommande) | `DokKodi-Remote-android-universal.apk` |

L'APK est signé avec une clé de debug : autorisez l'installation depuis des
sources inconnues pour l'installer.

## Architecture

```mermaid
flowchart LR
    subgraph desktop["App desktop (Tauri)"]
        subgraph page["Page web"]
            ui["Interface React"]
            plugins["Plugins<br/>un Web Worker chacun"]
        end
        subgraph core["Cœur Rust"]
            cmds["Commandes Tauri<br/>et plugin HTTP"]
            media["Serveur de médias<br/>127.0.0.1"]
            api["API d'appairage<br/>:4242"]
        end
    end

    user(("Utilisateur"))
    nas[("NAS<br/>DLNA")]
    web(["Sites déclarés<br/>par les plugins"])
    phone(["App mobile<br/>(télécommande)"])

    user -- "regarde, clique" --> ui
    user -- "touche" --> phone
    plugins -- "broker de permissions" --> ui
    ui -- "invoke()" --> cmds
    cmds -- "https" --> web
    ui -- "vidéo, HTTP + Range" --> media
    media -- "Browse UPnP, HTTP" --> nas
    phone -- "réseau local" --> api
```

Le cœur Rust fait le travail réseau et sert les médias à l'interface via un
serveur local : la page web ne parle jamais directement au réseau. Les
plugins tournent chacun dans leur Web Worker, et chaque requête passe par un
broker qui vérifie les permissions déclarées. Les détails sont dans
[desktop/README.md](./desktop/README.md).

## Démarrage rapide pour les contributeurs

Les règles complètes (signature des commits, Conventional Commits, flux des
PR) sont dans [CONTRIBUTING.md](./CONTRIBUTING.md). Lisez-le avant votre
première PR.

### Prérequis

- **Linux ou macOS :** [Nix](https://install.determinate.systems/) avec les
  flakes activés.
- **Windows :** au choix
  - **WSL 2** (recommandé) avec Nix, le dépôt dans le système de fichiers
    Linux (`~/…`, pas `/mnt/c/…`) et WSLg pour la fenêtre desktop ;
  - **sans Nix :** [Git for Windows](https://gitforwindows.org/),
    [just](https://just.systems/man/en/packages.html),
    [Node.js 24](https://nodejs.org/), [Rust](https://rustup.rs/), les
    [prérequis Tauri](https://tauri.app/start/prerequisites/), et pour
    Android [Android Studio](https://developer.android.com/studio) avec un
    JDK 17 et `ANDROID_HOME` défini.

> **Espace disque :** un environnement desktop plus Android demande environ
> 20 Go, et le store Nix ne cesse de grossir. Le shell prévient au-delà de
> 10 Gio ; libérez de la place avec `nix-collect-garbage -d`.

Le premier `nix develop` dans un terminal propose aussi d'installer le SDK
Android (il vous demande d'accepter les licences de Google). Pour ne
travailler que sur le desktop, passez-vous-en avec `ANDROID_SDK_INSTALL=0`.

### Recettes just

```bash
nix develop          # entrer dans le shell de dev (le premier lancement télécharge tous les outils)
just dev             # fenêtre desktop + serveur de dev Expo, avec rechargement à chaud
just ci              # tous les contrôles de la CI ; à lancer avant d'ouvrir une PR
```

Au quotidien :

| Recette | Rôle |
| ------- | ---- |
| `just desktop-dev` | l'app desktop seule, avec rechargement à chaud |
| `just desktop-screenshot` | l'app desktop sans écran, pilotée puis capturée en PNG ([détails](./docs/desktop/headless-screenshot.md)) |
| `just mobile-start` | le serveur de dev Expo seul ; appuyez sur `a` pour ouvrir Android |
| `just nas-up` | démarrer un NAS de test local (SMB, NFS, DLNA) dans Docker |
| `just plugin-new <nom> [type]` | créer un plugin à partir d'un modèle |
| `just plugins-check`, `just plugins-pack` | vérifier les plugins, les construire dans `plugins/dist/` |
| `just desktop-build`, `just mobile-apk` | construire les installateurs en local |

Lancez `just` pour lister toutes les recettes, ou lisez le [justfile](./justfile).

### Organisation

```
desktop/          app Tauri : src/ (interface React), src-tauri/ (cœur Rust)
mobile/           app Expo (React Native + NativeWind), Android
plugins/          plugins d'exemple (manifest.json + main.js) et types de leur API
nas/              NAS de test local pour le développement
docs/             documentation développeur et journal de dépannage
nix/, flake.nix   shell de dev, un fichier par outil épinglé
justfile          commandes du projet
.github/          CI, workflows de release, ruleset, modèles d'issue
```

### Configuration

| Variable | Fichier | Rôle |
| -------- | ------- | ---- |
| `ANDROID_HOME` | `.env` | emplacement du SDK Android (par défaut `~/Android/Sdk`) |
| `ANDROID_SDK_INSTALL` | `.env` | `0` empêche le shell d'installer le SDK Android |
| `TAURI_DEV_HOST` | `.env` | hôte d'écoute du serveur de dev Vite, pour qu'un téléphone l'atteigne |
| `NAS_PORT` | `.env` | port DLNA du NAS de test local (par défaut `8200`) |
| `DOKKODI_API_PORT` | `desktop/.env` | port de l'API d'appairage (par défaut `4242`) |
| `DOKKODI_CORE_DUMP_LIMIT` | `desktop/.env` | taille maximale des core dumps, `1` pour aucun |

Le shell de dev crée `.env` ; copiez vous-même `desktop/.env.example` vers
`desktop/.env`. Les apps construites utilisent les valeurs par défaut.

## Pour aller plus loin

- [desktop/README.md](./desktop/README.md) : l'organisation de l'app desktop, ses logs
- [mobile/README.md](./mobile/README.md) : l'app mobile
- [nas/README.md](./nas/README.md) : le NAS de test local
- [docs/plugins](./docs/plugins/README.md) : écrire des plugins, modèle de sécurité
- [docs/desktop/http-api.md](./docs/desktop/http-api.md) : API d'appairage
- [docs/troubleshooting](./docs/troubleshooting/) : problèmes connus et solutions
- [.github/workflows/README.md](./.github/workflows/README.md) : CI et release

## Mainteneurs

- [@Julian52575](https://github.com/Julian52575)
- [@Antoineweisse](https://github.com/Antoineweisse)
- [@Arthur489](https://github.com/arthur489)

## Usage de l'IA

Une partie de ce dépôt a été rédigée avec Claude Code. Chaque changement
assisté par IA est relu et testé par un humain, et porte un trailer
`Co-Authored-By:` qui nomme l'assistant.

---

© 2026 Julian Bottiglione &lt;julian.bottiglione@epitech.eu&gt;
