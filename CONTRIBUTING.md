# Contribuer

Rien n'arrive sur `main` autrement que par une pull request qui ferme une issue.
Lire le [README](README.md) pour la stack et respecter le
[Code de conduite](CODE_OF_CONDUCT.md).

## Démarrage rapide

1. Installer [Nix](https://install.determinate.systems/) avec les flakes et lancer
   `nix develop` (ou `direnv allow`). Il fournit tous les outils, crée `.env`
   et active les hooks git.
2. Configurer une fois la signature des commits ([comment](#2-branche-et-commits)).
3. `just install`, puis `just dev` pour lancer ensemble l'application desktop
   et le serveur Expo (`just desktop-dev` ou `just mobile-start` pour l'une des
   deux). Le premier `nix develop` interactif propose aussi d'installer le SDK
   Android pour les builds mobiles ; répondre `n` ou mettre
   `ANDROID_SDK_INSTALL=0` dans `.env` pour s'en passer.
4. Avant chaque push, lancer `just ci`. Il exécute les mêmes vérifications que la CI.

Pas de Nix ? Voir [Prérequis](README.md#prérequis) dans le README.

| Où | Quoi |
| -- | ---- |
| `desktop/src/` | frontend desktop (React, Vite, Tailwind, shadcn/ui) |
| `desktop/src-tauri/` | backend desktop (Rust) ; les fonctions `#[tauri::command]` sont appelées depuis React avec `invoke` |
| `mobile/` | application Android (Expo, React Native, NativeWind) |
| `nix/`, `flake.nix` | le shell de dev, un outil épinglé par fichier |
| `.github/workflows/` | CI, releases, analyses de sécurité |

## De l'idée à la release

```mermaid
flowchart LR
    ISSUE["Issue"] --> BRANCH["Branche"] --> PR["Pull request"]
    PR -- "checks verts + 1 approbation + squash" --> MAIN["main"]
    MAIN -- "fusionner la Release PR" --> RELEASE["Release"]
```

### 1. Issue

En ouvrir une avec un formulaire (Feature, Bug, R&D ou Debt). Pour signaler une
vulnérabilité, utiliser l'avis de sécurité privé accessible depuis la page
*New issue*, jamais une issue publique.

### 2. Branche et commits

- Brancher depuis `main` (`feat/add-settings-page`, `42-fix-window-crash`) ; ne
  jamais pousser sur `main`, et rebaser plutôt que fusionner `main`.
- Les messages de commit et les titres de PR sont des
  [Conventional Commits](https://www.conventionalcommits.org/fr/v1.0.0/#résumé),
  en anglais : `<type>[(scope)][!]: description`, en minuscules, sans point
  final, par exemple `feat(mobile): add a settings screen`. Types : `feat fix
  docs style refactor perf test build ci chore revert` ; scopes : `desktop`,
  `mobile`, `ci`, `nix`, `docs`.
- Le type détermine la prochaine version : `fix` donne un patch, `feat` une
  mineure, `!` ou un pied de page `BREAKING CHANGE:` une majeure. Les autres
  types ne déclenchent pas de release.

- Les commits doivent être **signed off** (`git commit -s`) et **signés**.
  Configuration unique de la signature SSH, puis ajouter la clé sur GitHub en
  tant que *Signing Key*
  ([docs](https://docs.github.com/fr/authentication/managing-commit-signature-verification/about-commit-signature-verification)) :

  ```bash
  git config --global gpg.format ssh
  git config --global user.signingkey ~/.ssh/id_ed25519.pub
  git config --global commit.gpgsign true
  ```

Le hook `commit-msg` vérifie tout cela en local. Ce n'est qu'un retour
anticipé ; la CI et le ruleset de branche sont le vrai garde-fou. Désactiver la
vérification de signature avec `git config hooks.requireSignature false`.

### 3. Pull request

- Remplir le modèle et lier l'issue avec `Closes #NNN`. Le titre de la PR
  devient le commit squashé sur `main`.
- Il faut 1 approbation, tous les fils de discussion résolus, et l'unique check
  obligatoire `ci-required` au vert sur une branche à jour avec `main`.

**Lire les retours de la CI.** Ouvrir la page **Summary** du run (le lien
*Details* d'un check, puis *Summary*). Chaque job y écrit un court résultat,
inutile donc de lire les logs pour savoir ce qui s'est passé :

- **Which jobs run** liste ce que la PR a touché et ce qui a été ignoré.
- Chaque job a un verdict d'une ligne (✅ réussi, ❌ échoué, ⚪ ignoré) ; les
  jobs de test ajoutent le nombre de tests et la couverture.
- **CI result** est le tableau derrière `ci-required`.

Sur une PR, seuls les jobs dont les fichiers ont changé tournent ;
`ci-required` accepte un job ignoré mais jamais un échec. Une modification de
`ci.yml`, un push sur `main` et un lancement manuel vérifient tout.

| Job | Tourne quand la PR touche | Reproduire en local |
| --- | ------------------------- | ------------------- |
| `node` (desktop) | `desktop/` hors `src-tauri/` | `just desktop-check` |
| `node` (mobile) | `mobile/` | `just mobile-check` |
| `rust` (desktop) | `desktop/src-tauri/` ou tout `*.rs` | `just desktop-check` |
| `devshell` | `flake.nix`, `flake.lock`, `nix/`, `justfile`, `.env.example` | `nix flake check --no-build` |
| `workflow-lint`, `zizmor` | `.github/` | `just lint-workflows` |
| `dependencies-audit` | un `package-lock.json` ou `Cargo.lock` | mettre à jour la dépendance |

Aussi sur chaque PR : `conventional-title` (indicatif : le titre est-il un
Conventional Commit ?), `pr-body` (indicatif : la PR a-t-elle une
description ?), `docs-updated` (indicatif : du code change-t-il
sans aucun fichier Markdown ?), `docs-links` (indicatif : les liens des fichiers
Markdown modifiés fonctionnent-ils ?), et le `ci-sast-required` optionnel (CodeQL, SonarQube ;
voir [`.sast/README.md`](.sast/README.md)).

Avant d'ouvrir : issue liée, titre en Conventional Commit, branche rebasée,
`just ci` au vert, tests et docs à jour, modifications assistées par IA relues
ligne par ligne.

### PR stack

Pour faciliter la fusion de plusieurs PR formant une même itération, nous
utilisons GH PR Stack.

### 4. Release

Jamais à la main. release-please garde ouverte une Release PR avec la
prochaine version et le changelog ; la fusionner crée le tag de la release, et
`release-to-installer.yml` y attache `DokKodi-Desktop-linux-amd64.deb`,
`DokKodi-Desktop-windows-x64.msi` et `DokKodi-Remote-android-universal.apk`.

## Règles

### Documentation

#### Mise à jour

Avant de merge chaque PR, le contributeur se doit de mettre à jour la documentation afin qu'elle reflète le code.

#### Langue

Toute la documentation est rédigée en **français**, la langue de l'équipe :
les fichiers Markdown du dépôt (`README.md`, `CONTRIBUTING.md`, `AGENTS.md`,
`docs/`, …) et le modèle de PR. Le code, les messages de
commit et les titres de PR restent en anglais. Les nouveaux commentaires
dans le code sont en français ; les commentaires existants en anglais restent
tels quels.

## Dépannage

Un problème rencontré et résolu ? Ajouter un fichier Markdown sous
[`docs/troubleshooting/`](docs/troubleshooting/), dans un sous-dossier par
domaine, avec l'**Erreur** (ce que vous avez vu), les **Occurrences** (dates,
environnement), la **Cause** et la **Solution**, rédigé pour quelqu'un qui
n'était pas là. Même cause qu'une entrée existante ? Y ajouter plutôt une
occurrence. Voir [`nix/disk-space.md`](docs/troubleshooting/nix/disk-space.md)
pour un exemple.
