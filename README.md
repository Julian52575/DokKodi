<!-- The badge stays empty until the first Scorecard PR is merged (see openssf-scorecard.yml). -->
[![OpenSSF Scorecard](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJulian52575%2FDokKodi%2Fmain%2F.readme-badges%2Fscorecard-badge.json)](./.readme-badges/scorecard-results.json)

# DokKodi

## TLDR

DokKodi is a media center. The **desktop app** browses the media servers on
your network (DLNA, such as a NAS) and plays their videos. The **mobile app**
pairs with it over the local network to act as a remote.

Everything stays on your network: no account, no cloud. Extra features come
as **plugins**, each sandboxed and allowed only what it declares.

## Release

Download the installer for your platform from the
[latest release](../../releases/latest):

| Platform | File |
| -------- | ---- |
| Linux (Debian, Ubuntu) | `DokKodi-Desktop-linux-amd64.deb` |
| Windows | `DokKodi-Desktop-windows-x64.msi` |
| Android (remote) | `DokKodi-Remote-android-universal.apk` |

The APK is signed with a debug key: allow installs from unknown sources to sideload it.

## Architecture

```mermaid
flowchart LR
    subgraph desktop["Desktop app (Tauri)"]
        ui["React UI"]
        plugins["Plugins<br/>one Web Worker each"]
        core["Rust core"]
        media["Media server<br/>127.0.0.1"]
        api["Pairing API<br/>:4242"]
    end

    user(("User"))
    nas[("NAS<br/>DLNA")]
    phone(["Mobile app<br/>(remote)"])

    user -- "watches, clicks" --> ui
    user -- "taps" --> phone
    plugins -- "permission broker" --> ui
    ui -- "invoke()" --> core
    ui -- "video, HTTP + Range" --> media
    media -- "UPnP browse, HTTP" --> nas
    phone -- "local network" --> api
```

The Rust core does the network work and serves media to the UI through a
local server, so the web page never talks to the network directly. Plugins
run in their own Web Worker and every request goes through a broker that
checks their declared permissions. Details are in
[desktop/README.md](./desktop/README.md).

## Quick start for collaborators

The full rules (commit signing, Conventional Commits, PR flow) are in
[CONTRIBUTING.md](./CONTRIBUTING.md). Read it before your first PR.

### Requirements

- **Linux or macOS:** [Nix](https://install.determinate.systems/) with
  flakes enabled. Optionally [direnv](https://direnv.net/) +
  [nix-direnv](https://github.com/nix-community/nix-direnv) to load the
  shell on `cd`.
- **Windows:** either
  - **WSL 2** (recommended) with Nix, the repo in the Linux filesystem
    (`~/…`, not `/mnt/c/…`) and WSLg for the desktop window; or
  - **without Nix:** [Git for Windows](https://gitforwindows.org/),
    [just](https://just.systems/man/en/packages.html),
    [Node.js 24](https://nodejs.org/), [Rust](https://rustup.rs/), the
    [Tauri prerequisites](https://tauri.app/start/prerequisites/), and for
    Android [Android Studio](https://developer.android.com/studio) with a
    JDK 17 and `ANDROID_HOME` set.

> **Disk usage:** a desktop plus Android setup needs about 20 GB, and the
> Nix store keeps growing. The shell warns past 10 GiB; reclaim space with
> `nix-collect-garbage -d`.

The first `nix develop` in a terminal also offers to install the Android
SDK (it asks you to accept Google's licences). Desktop-only work can skip it
with `ANDROID_SDK_INSTALL=0`.

### Just recipes

```bash
nix develop          # enter the dev shell (first run downloads every tool)
just dev             # desktop window + Expo dev server, with hot reload
just ci              # every check CI runs; run it before opening a PR
```

Day to day:

| Recipe | Purpose |
| ------ | ------- |
| `just desktop-dev` | the desktop app alone, with hot reload |
| `just mobile-start` | the Expo dev server alone; press `a` to open Android |
| `just nas-up` | start a local test NAS (SMB, NFS, DLNA) in Docker |
| `just plugins-pack` | build the sample plugins into `plugins/dist/` |
| `just desktop-build`, `just mobile-apk` | build the installers locally |

Run `just` to list every recipe, or read the [justfile](./justfile).

### Layout

```
desktop/          Tauri app: src/ (React UI), src-tauri/ (Rust core)
mobile/           Expo app (React Native + NativeWind), Android
plugins/          sample plugins (manifest.json + main.js)
nas/              local test NAS for development
docs/             developer docs and troubleshooting log
nix/, flake.nix   dev shell, one file per pinned tool
justfile          project commands
.github/          CI, release workflows, ruleset, issue templates
```

### Configuration

| Variable | File | Purpose |
| -------- | ---- | ------- |
| `ANDROID_HOME` | `.env` | where the Android SDK lives (default `~/Android/Sdk`) |
| `ANDROID_SDK_INSTALL` | `.env` | `0` stops the shell from installing the Android SDK |
| `TAURI_DEV_HOST` | `.env` | host the Vite dev server listens on, so a phone can reach it |
| `NAS_PORT` | `.env` | DLNA port of the local test NAS (default `8200`) |
| `DOKKODI_API_PORT` | `desktop/.env` | pairing API port (default `4242`) |
| `DOKKODI_CORE_DUMP_LIMIT` | `desktop/.env` | core dump size limit, `1` means none |

`.env` is created by the dev shell; copy `desktop/.env.example` to
`desktop/.env` yourself. Built apps use the defaults.

## Going further

- [desktop/README.md](./desktop/README.md): how the desktop app fits together, its logs
- [mobile/README.md](./mobile/README.md): the mobile app
- [nas/README.md](./nas/README.md): the local test NAS
- [docs/plugins](./docs/plugins/README.md): writing plugins, security model
- [docs/desktop/http-api.md](./docs/desktop/http-api.md): pairing API
- [docs/troubleshooting](./docs/troubleshooting/): known problems and fixes
- [.github/workflows/README.md](./.github/workflows/README.md): CI and release

## Maintainers

- Julian Bottiglione ([@Julian52575](https://github.com/Julian52575))

## AI usage disclosure

Parts of this repository were drafted with Claude Code. Every AI-assisted
change is reviewed and tested by a human, and carries a `Co-Authored-By:`
trailer naming the assistant.

---

© 2026 Julian Bottiglione &lt;julian.bottiglione@epitech.eu&gt;
