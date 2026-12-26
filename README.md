<!-- Le badge reste vide jusqu'à la fusion de la première PR Scorecard (voir openssf-scorecard.yml). -->
[![OpenSSF Scorecard](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJulian52575%2FDokKodi%2Fmain%2F.readme-badges%2Fscorecard-badge.json)](.readme-badges/scorecard-results.json)

# DokKodi

Un dépôt, deux applications, un seul shell de développement :

| Application | Dossier | Stack |
| ----------- | ------- | ----- |
| Desktop | [`desktop/`](desktop/) | [Tauri 2](https://tauri.app/) : frontend [React](https://react.dev/) + [Vite](https://vite.dev/) + [Tailwind](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/), backend Rust (`desktop/src-tauri/`) |
| Mobile | [`mobile/`](mobile/) | [Expo](https://expo.dev/) / [React Native](https://reactnative.dev/) + [NativeWind](https://www.nativewind.dev/), Android |

```mermaid
flowchart LR
    subgraph SHELL["Shell de dev — flake.nix, nix/, justfile"]
        direction LR

        subgraph DESKTOP["desktop/ — application Tauri 2"]
            FRONT["src/<br/>React + Vite + Tailwind + shadcn/ui<br/>(WebView)"]
            BACK["src-tauri/<br/>Rust<br/>fonctions tauri::command"]
            FRONT -- "IPC Tauri : invoke()" --> BACK
            BACK -- "JSON (serde)" --> FRONT
        end

        subgraph MOBILE["mobile/ — application Expo"]
            APP["App.tsx, src/<br/>React Native + NativeWind"]
            METRO["Serveur de dev Expo<br/>(Metro)"]
            METRO -- "bundle JS<br/>HTTP + WebSocket" --> APP
        end
    end

    DEVICE["Appareil / émulateur Android"]
    APP -. "ADB (just mobile-android)" .-> DEVICE

    subgraph GH[".github/ — GitHub Actions"]
        CI["ci.yml, ci-sast.yml<br/>lint, tests, CodeQL"]
        REL["release-please.yml<br/>release-to-installer.yml"]
    end

    SHELL -- "PR → ci-required" --> CI
    DESKTOP -- "build .deb, .msi" --> REL
    MOBILE -- "build .apk" --> REL
```

Les deux applications ne communiquent pas encore entre elles : aucun protocole
desktop ↔ mobile n'est implémenté pour l'instant.

## Démarrage rapide

1. Installer [Nix](https://install.determinate.systems/) avec les flakes activés
   (Linux ou macOS ; sous Windows, utiliser [WSL 2](https://learn.microsoft.com/windows/wsl/install),
   voir [Prérequis](#prérequis)).
2. Cloner le dépôt et entrer dans le shell de développement. Le premier
   lancement télécharge tous les outils :

   ```bash
   nix develop
   ```

3. Installer les dépendances et commencer à travailler :

   ```bash
   just install        # npm ci dans desktop/ et mobile/
   just dev            # fenêtre desktop + serveur de dev Expo, ensemble
   ```

   `just dev` installe lui-même les dépendances manquantes : la première ligne
   de l'étape 3 est donc facultative. Pour ne travailler que sur une
   application : `just desktop-dev` ou `just mobile-start`.
4. **Mobile uniquement :** le premier `nix develop` dans un terminal (étape 2)
   installe aussi le SDK Android dans `ANDROID_HOME` (par défaut `~/Android/Sdk`)
   et demande d'accepter les licences de Google (il fournit le lien). Cette
   étape est ignorée si le SDK est déjà présent, ou avec `ANDROID_SDK_INSTALL=0`
   dans `.env`. Appuyer sur `a` dans le terminal Expo pour ouvrir l'application
   sur un émulateur ou un appareil connecté, ou lancer `just mobile-android`.
   Le travail desktop n'a pas besoin du SDK Android.
5. Avant d'ouvrir une pull request, lancer `just ci` et lire
   [CONTRIBUTING.md](CONTRIBUTING.md) (signature des commits, Conventional Commits).

`just` seul liste toutes les commandes.

### Prérequis

- [Nix](https://install.determinate.systems/) avec les flakes activés, sous Linux ou macOS.
- **Windows :** le flake ne fonctionne pas nativement. Au choix :
  - **utiliser WSL 2** (recommandé) avec le dépôt dans le système de fichiers
    Linux (`~/…`, pas `/mnt/c/…`) ; la fenêtre desktop nécessite WSLg ;
  - **se passer du flake** et installer [Git for Windows](https://gitforwindows.org/)
    (son bash exécute le `justfile` et les hooks git), [just](https://just.systems/man/en/packages.html),
    [Node.js 24](https://nodejs.org/), [Rust](https://rustup.rs/) et les
    [prérequis Tauri](https://tauri.app/start/prerequisites/). Pour Android,
    ajouter [Android Studio](https://developer.android.com/studio) et un
    JDK 17, avec `ANDROID_HOME` défini.
- **Linux sans Nix :** les mêmes outils, plus les bibliothèques système Tauri
  de votre distribution (WebKitGTK 4.1, GTK 3, libsoup 3, librsvg, OpenSSL).

> **Espace disque :** le store Nix grossit sans bruit et peut atteindre
> plusieurs dizaines de Go ; une installation desktop plus Android demande
> environ 20 Go. Le shell avertit quand `/nix/store` dépasse 10 Gio ; vérifier
> avec `du -sh /nix/store`, libérer avec `nix-collect-garbage -d`. Voir la page
> [Storage optimization](https://wiki.nixos.org/wiki/Storage_optimization) du
> wiki NixOS pour d'autres moyens de le réduire, et
> [docs/troubleshooting/nix/disk-space.md](docs/troubleshooting/nix/disk-space.md)
> pour WSL.

Facultatif : [direnv](https://direnv.net/) + [nix-direnv](https://github.com/nix-community/nix-direnv)
et `direnv allow` chargent le shell automatiquement à chaque `cd`.

### Ce que fait le shell

`nix develop` exécute les étapes ci-dessous à chaque entrée. Sans Nix, lancer
une fois la commande de chaque étape depuis la racine du dépôt.

1. **Met les outils épinglés dans le `PATH`** : `just`, `node`/`npm`, `cargo`,
   `rustc`, `clippy`, `rustfmt`, un JDK 17, `sdkmanager`, `jq`, `openssl`,
   `curl`, `actionlint`, `shellcheck`, `check-jsonschema`, `zizmor` et
   `pin-github-action`, plus les bibliothèques système Tauri sous Linux (voir
   `flake.nix` et `nix/tools.nix`).

2. **Crée `.env`** à partir de `.env.example`, ajoute à un `.env` existant les
   variables nouvelles dans `.env.example`, et remplace une fois pour toutes
   chaque valeur `change-me-*` par un secret aléatoire. `just` charge `.env`
   lui-même (`set dotenv-load`).

   ```bash
   [ -e .env ] || cp .env.example .env
   for key in $(sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p' .env.example); do
     grep -qE "^$key=" .env || grep -E "^$key=" .env.example >> .env
   done
   for key in $(sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)="?change-me-.*/\1/p' .env); do
     sed -i.bak "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env && rm -f .env.bak
   done
   ```

3. **Localise le SDK Android** : `ANDROID_HOME` (sinon `~/Android/Sdk`) est
   exporté et son `platform-tools` ajouté au `PATH`. S'il n'y a pas de SDK et
   que le shell est interactif, il affiche le lien vers les
   [conditions de licence de Google](https://developer.android.com/studio/terms)
   et demande une seule fois si vous les acceptez ; sur `y`, il accepte les
   licences et installe `platform-tools`, et Gradle récupère le reste au
   premier build. Les entrées non interactives (CI, scripts) n'installent jamais rien.

   ```bash
   yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses
   sdkmanager --sdk_root="$ANDROID_HOME" "platform-tools"
   ```

4. **Active les hooks git** de `.githooks/` (Conventional Commit, commits
   signés et signed-off — voir [CONTRIBUTING.md](CONTRIBUTING.md)) :

   ```bash
   git config --local core.hooksPath .githooks
   ```

### Commandes just

| commande | rôle |
| -------- | ---- |
| `just install` | `npm ci` dans `desktop/` et `mobile/` |
| `just dev` | lance l'application desktop et le serveur de dev Expo ensemble (installe d'abord les `node_modules` manquants) |
| `just desktop-dev` | lance l'application desktop avec rechargement à chaud (`tauri dev`) |
| `just desktop-build` | construit les installeurs desktop dans `desktop/src-tauri/target/release/bundle` |
| `just desktop-check` | vérifie les types et construit le frontend ; `cargo fmt --check`, `clippy`, `cargo test` |
| `just mobile-start` | démarre le serveur de dev Expo |
| `just mobile-android` | construit et lance sur un appareil connecté ou un émulateur |
| `just mobile-prebuild` | génère le projet natif dans `mobile/android` (ignoré par git) |
| `just mobile-apk` | construit un APK release avec Gradle |
| `just mobile-check` | eslint, prettier et `tsc` sur l'application mobile |
| `just ci` | tout ce qui précède plus `lint-workflows` |
| `just lint-workflows` | actionlint + zizmor + vérification de schéma, comme la CI |

## Gouvernance

Les règles (issue → branche → PR, Conventional Commits, checks obligatoires)
sont dans **[CONTRIBUTING.md](CONTRIBUTING.md)**. Elles sont imposées par des
réglages du dépôt qu'un script applique, avec un [`gh`](https://cli.github.com/) authentifié :

```bash
scripts/apply-governance.sh [owner/name]
```

Il peut être relancé sans risque, et configure :

- **Ruleset de branche** depuis `.github/rulesets/main.json` : PR avec 1
  approbation (des code owners si un `CODEOWNERS` existe), fils de discussion
  résolus, l'unique check obligatoire `ci-required` sur une branche à jour,
  historique linéaire, ni force-push ni suppression, aucun contournement. Il
  peut aussi être importé à la main : *Settings → Rules → Rulesets → Import*.
  Voir [About rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets).
- **Fusions :** squash uniquement, titre de la PR comme commit, branches
  supprimées automatiquement, auto-merge autorisé.
- **Actions :** `GITHUB_TOKEN` par défaut en lecture seule.
- **Sécurité** (au mieux, selon votre offre) : alertes et correctifs
  Dependabot, secret scanning + push protection, signalement privé de
  vulnérabilités.
- Les labels d'issue utilisés par les formulaires d'issue.

Pour aussi *imposer* les commits signés sur GitHub, ajouter
`{ "type": "required_signatures" }` aux `rules` du ruleset et relancer.

## CI et automatisation

Tous les workflows suivent le même durcissement : actions épinglées à un SHA
de commit (commentaire `# vX.Y.Z`, maintenu avec `pin-github-action`),
`permissions:` minimales, `timeout-minutes`, `step-security/harden-runner`,
`persist-credentials: false`, et aucun `${{ … }}` dans `run:`. Contexte :
[le guide de durcissement de sécurité de GitHub](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions).

| Workflow | Rôle |
| -------- | ---- |
| `ci.yml` | sur une PR, seuls les jobs dont les fichiers ont changé tournent (voir [CONTRIBUTING.md](CONTRIBUTING.md)) ; évaluation du flake, lint + vérification des types + build de chaque application, `cargo fmt`/`clippy`/`test` sur le crate Tauri, actionlint, zizmor, audit des dépendances par [osv-scanner](https://google.github.io/osv-scanner/) (lockfiles npm et Cargo) ; le tout conditionné par l'unique job `ci-required` |
| `ci-sast.yml` | [CodeQL](https://codeql.github.com/docs/) toujours, [SonarQube Cloud](https://docs.sonarsource.com/sonarqube-cloud/) quand son token est défini ; voir [`.sast/README.md`](.sast/README.md) |
| `check-contributing-rules.yml` | un job indicatif par règle de CONTRIBUTING.md : titre de PR en Conventional Commit (`conventional-title`), description de PR présente (`pr-body`), doc mise à jour quand le code change (`docs-updated`), liens valides dans les fichiers Markdown modifiés (`docs-links`) |
| `openssf-scorecard.yml` | [OpenSSF Scorecard](https://scorecard.dev/) hebdomadaire ; les résultats vont sur la branche `openssf-update` et dans une issue avec un lien de PR en un clic. Le badge du README lit le résultat fusionné depuis `main`. |
| `release-please.yml` | garde ouverte une Release PR [release-please](https://github.com/googleapis/release-please) ; la fusionner crée le tag et publie la release |
| `release-to-installer.yml` | à la release : construit `DokKodi-Desktop-linux-amd64.deb`, `DokKodi-Desktop-windows-x64.msi` et `DokKodi-Remote-android-universal.apk` et les attache à la release qui l'a déclenché |
| `make-pr-draft.yml` | optionnel (variable `MAKE_PR_DRAFT=true`) : les nouvelles PR démarrent en brouillon |
| `notify-discord-review-requested.yml` | optionnel (secret `DISCORD_WEBHOOK_URL`) : publie les demandes de review dans un salon Discord |

### Secrets et variables Actions

| Nom | Type | Utilisé par |
| --- | ---- | ----------- |
| `RELEASE_PLEASE_GITHUB_TOKEN` | secret, **obligatoire** | `release-please.yml` : PAT fine-grained ou token de GitHub App avec *Contents* et *Pull requests* en lecture/écriture. Le token intégré n'est volontairement pas utilisé : les releases qu'il crée ne déclenchent pas `release-to-installer.yml`. |
| `SONARQUBE_TOKEN` | secret | le job SonarQube ; ignoré s'il n'est pas défini |
| `SAST_REPORT_TOKEN` | secret | commit des rapports SAST sur `main` ; nécessite un contournement du ruleset |
| `DISCORD_WEBHOOK_URL` | secret | notifications de review sur Discord |
| `MAKE_PR_DRAFT` | variable | `true` crée les nouvelles PR en brouillon |

`.github/actions/setup-devshell` installe Nix et met le store en cache dans le
cache de GitHub Actions (aucun compte nécessaire).

## Arborescence

```
desktop/                               application Tauri : src/ (React), src-tauri/ (Rust)
mobile/                                application Expo : App.tsx, src/ (React Native + NativeWind)
plugins/                               sources des plugins (manifest.json + main.js) et epikodi.d.ts (types) ; `just plugin-new`, `just plugins-check`, `just plugins-pack`
flake.nix, flake.lock, nix/            shell de dev ; un fichier par outil épinglé
justfile                               commandes du projet
.env.example                           modèle pour .env
.githooks/                             vérifications commit-msg
.github/workflows/, .github/actions/   workflows de CI, de release et d'audit
.github/rulesets/main.json             ruleset de branche
.github/ISSUE_TEMPLATE/, PULL_REQUEST_TEMPLATE.md
.sast/                                 configuration SAST et scripts de rapport
scripts/apply-governance.sh            applique les réglages du dépôt
scripts/new_plugin.py                  crée un plugin à partir d'un modèle
scripts/pack_plugins.py                compresse chaque plugins/<nom>/ en .epkg (+ SHA256SUMS)
release-please-config.json, .release-please-manifest.json
docs/desktop/                          serveurs HTTP de l'app desktop : API d'appairage et serveur de médias
docs/plugins/                          guide du développeur de plugins et modèle de sécurité
docs/adr/                              décisions d'architecture
docs/troubleshooting/                  journal des incidents, un sous-dossier par domaine
CONTRIBUTING.md, AGENTS.md
```

## Travailler sur les applications

- **Outils :** chaque outil du shell de dev est épinglé dans son propre
  `nix/<tool>.nix` (listé dans `nix/tools.nix`) à sa dernière release
  **précompilée**, donc `nix develop` ne fait que télécharger. Chaque fichier
  indique comment le mettre à jour. Seules les bibliothèques Linux de Tauri
  viennent de nixpkgs, faute de binaire fourni en amont.
- **Plugins :** chacun tourne dans son propre Web Worker, derrière un broker de
  permissions ; voir [docs/plugins](docs/plugins/README.md). Pour les essayer :
  `just plugins-pack`, puis *Parcourir un catalogue…* dans l'app et choisir le
  dossier `plugins/dist/`.
- **Commandes desktop :** les fonctions Rust marquées `#[tauri::command]` dans
  `desktop/src-tauri/src/lib.rs` (commandes des plugins dans `plugins.rs`) sont appelées depuis React avec `invoke`. Voir
  [calling Rust](https://tauri.app/develop/calling-rust/).
- **Mobile :** le projet natif `mobile/android` est généré par `expo prebuild`
  et jamais commité ; l'application se configure dans `mobile/app.json`.
- **Installeurs de release :** le workflow de release livre l'application
  desktop en `.deb` et `.msi`, et l'application mobile en `.apk` (une
  application Android n'a pas de `.deb`/`.msi`). L'APK est signé avec le
  keystore de debug d'Expo, suffisant pour l'installation manuelle ; ajouter
  un keystore de release avant de publier sur le Play Store.

## Utilisation de l'IA

Certaines parties de ce dépôt ont été rédigées avec Claude Code. Chaque
modification assistée par IA est relue et testée par un humain, et porte un
trailer `Co-Authored-By:` nommant l'assistant.

---

© 2026 Julian Bottiglione &lt;julian.bottiglione@epitech.eu&gt;
