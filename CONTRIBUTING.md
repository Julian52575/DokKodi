# Contribuer

Rien n'arrive sur `main` sans une pull request qui ferme une issue.
Installez le shell de dev avec le
[Démarrage rapide pour les contributeurs](./README.md#démarrage-rapide-pour-les-contributeurs)
du README, puis suivez les règles ci-dessous et le
[Code de conduite](./CODE_OF_CONDUCT.md).

## De l'idée à la release

```mermaid
flowchart LR
    ISSUE["Issue"] --> BRANCH["Branche"] --> PR["Pull request"]
    PR -- "contrôles verts + 1 approbation + squash" --> MAIN["main"]
    MAIN -- "fusion de la PR de release" --> RELEASE["Release"]
```

### 1. Issue

Ouvrez-en une avec un formulaire (Feature, Bug, R&D ou Debt). Pour signaler
une vulnérabilité, utilisez l'avis de sécurité privé proposé sur la page
*New issue*, jamais une issue publique.

### 2. Branche et commits

- Partez de `main` (`feat/add-settings-page`, `42-fix-window-crash`) ; ne
  poussez jamais sur `main`, et rebasez plutôt que de fusionner `main`.
- **Les messages de commit et les titres de PR sont des
  [Conventional Commits](https://www.conventionalcommits.org/fr/v1.0.0/#résumé)** :
  `<type>[(scope)][!]: description`, en minuscules, sans point final, par
  exemple `feat(mobile): add a settings screen`. Types : `feat fix docs style
  refactor perf test build ci chore revert` ; scopes : `desktop`, `mobile`,
  `ci`, `nix`, `docs`.
  Le type fixe la prochaine version : `fix` donne un patch, `feat` une
  mineure, `!` ou un pied `BREAKING CHANGE:` une majeure. Les autres types ne
  publient rien.

- **Les commits doivent être signed-off** (`git commit -s`) **et signés**.
  Configurez une fois la signature SSH, puis ajoutez la clé sur GitHub comme
  *Signing Key*
  ([documentation](https://docs.github.com/fr/authentication/managing-commit-signature-verification/about-commit-signature-verification)) :

  ```bash
  git config --global gpg.format ssh
  git config --global user.signingkey ~/.ssh/id_ed25519.pub
  git config --global commit.gpgsign true
  ```

- **Recommandé** : marquez le code inachevé ou douteux avec un codetag, dans
  tous les langages : `TAG: what is left`, par exemple
  `// TODO: detect WebView2 crashes on Windows`.
  `TODO` pour du travail manquant, `FIXME` pour un bug connu, `HACK` pour un
  contournement, `XXX` pour du code risqué et `NOTE` pour un avertissement ;
  citez l'issue dans le texte s'il y en a une. Un format fixe les rend faciles
  à retrouver avec `grep`.

Le hook `commit-msg` vérifie tout cela en local. Voir
[clé de signature](https://docs.github.com/fr/authentication/managing-commit-signature-verification/telling-git-about-your-signing-key)
pour plus d'informations.

### 3. Pull request

- Remplissez le modèle et liez l'issue avec `Closes #NNN`. Le titre de la PR
  devient le commit squashé sur `main`.
- Il faut 1 approbation, tous les fils résolus, et le seul contrôle requis
  `ci-required` au vert, sur une branche à jour avec `main`.

### Lire le retour de la CI

Ouvrez la page **Summary** du run (le lien *Details* d'un contrôle, puis
*Summary*). Chaque job y écrit un court résultat, sans besoin des logs :

- **Which jobs run** liste ce que la PR a touché et ce qui a été sauté.
- Chaque job a un verdict d'une ligne (✅ réussi, ❌ échoué, ⚪ sauté) ; les
  jobs de test ajoutent leur nombre de tests et leur couverture.
  1. L'échec d'un job obligatoire doit être corrigé.
  2. L'échec d'un job non obligatoire s'examine au cas par cas, comme le
     contrôle de mise à jour de la documentation. Les reviewers s'en chargent.
  3. Un job sauté n'est pas un problème.
- **CI result** est le tableau derrière `ci-required`.

Sur une PR, seuls les jobs dont les fichiers ont changé tournent ;
`ci-required` accepte un job sauté mais jamais un échec. Une modification de
`ci.yml`, un push sur `main` et un lancement manuel vérifient tout.

| Job | Tourne quand la PR touche | Reproduire en local |
| --- | ------------------------- | ------------------- |
| `node` (desktop) | `desktop/` hors `src-tauri/` | `just desktop-check` |
| `node` (mobile) | `mobile/` | `just mobile-check` |
| `rust` (desktop) | `desktop/src-tauri/` ou un `*.rs` | `just desktop-check` |
| `devshell` | `flake.nix`, `flake.lock`, `nix/`, `justfile`, `.env.example` | `nix flake check --no-build` |
| `workflow-lint`, `zizmor` | `.github/` | `just lint-workflows` |
| `dependencies-audit` | un `package-lock.json` ou `Cargo.lock` | mettre à jour la dépendance |

Aussi sur chaque PR, à titre indicatif : `conventional-title` (le titre est un
Conventional Commit), `pr-body` (la PR a une description), `docs-updated` (un
fichier Markdown change avec le code), `docs-links` (les liens des fichiers
Markdown modifiés marchent) ; et `ci-sast-required` (audit par des outils
externes : CodeQL, SonarQube ; voir [`.sast/README.md`](./.sast/README.md)).

### Piles de PR

Quand plusieurs PR forment une même itération, empilez-les avec
[`gh stack`](https://github.com/github/gh-stack) : chaque PR vise la branche de
la précédente, et la pile se fusionne en partant du bas.

### Dépendances

Épinglez chaque dépendance directe (`package.json`, `Cargo.toml`) à une version
exacte ; `~` est toléré. `just scripts-check` refuse `^`, `*`, `latest` et les
versions partielles.

### 4. Release

Jamais à la main. release-please garde ouverte une PR de release avec la
prochaine version et le changelog ; la fusionner crée le tag de la release, et
`release-to-installer.yml` y attache `DokKodi-Desktop-linux-amd64.deb`,
`DokKodi-Desktop-windows-x64.msi` et `DokKodi-Remote-android-universal.apk`.

## Règles de code

- **Les outils** viennent du shell de dev Nix. Chaque outil a son propre
  `nix/<tool>.nix`, listé dans `nix/tools.nix`, épinglé à la dernière release
  que l'éditeur publie en **binaire précompilé**, avec un hash par plateforme
  et un commentaire qui explique comment le mettre à jour : `nix develop` doit
  seulement télécharger, jamais compiler. À défaut, dans l'ordre : un paquet
  officiel (une wheel PyPI), puis le build le plus récent de
  `cache.nixos.org` avec sa version vérifiée. Ne prenez directement dans
  nixpkgs que les bibliothèques sans binaire officiel (bibliothèques Linux de
  Tauri, GStreamer, Mesa), et ne remplacez jamais la source d'un paquet
  nixpkgs.
- **Les lockfiles** (`desktop/package-lock.json`, `mobile/package-lock.json`,
  `desktop/src-tauri/Cargo.lock`) sont commités ; la CI installe avec
  `npm ci`.
- **Pas de scripts propres à un OS** : les scripts utilitaires sont en
  Python 3 (bibliothèque standard seulement), pour tourner sur Linux, macOS
  et Windows. Les recettes du `justfile` tiennent sur une ligne.
- **Les secrets** ne vont jamais dans git. Une nouvelle variable va dans
  `.env.example` avec une valeur factice sans risque ; le shell de dev génère
  les valeurs `change-me-*`.
- **Les commits assistés par IA** portent un trailer `Co-Authored-By:` qui
  nomme l'assistant, et sont relus ligne par ligne avant la PR.

### Workflows

Dans `.github/`, lancez `just lint-workflows` (actionlint, zizmor, schéma)
avant de commiter, et :

- épinglez chaque action à un SHA de commit complet avec un commentaire
  `# vX.Y.Z` qui correspond (`pin-github-action` le fait) ;
- donnez des `permissions:` minimales au niveau du workflow, élargies par job
  seulement si besoin ;
- mettez `timeout-minutes` sur chaque job, `step-security/harden-runner` en
  première étape de chaque job, et `persist-credentials: false` sur chaque
  checkout ;
- n'interpolez jamais `${{ … }}` dans `run:` ; passez par `env:` ;
- rendez un nouveau job obligatoire en l'ajoutant à `ci-required.needs` dans
  `ci.yml`, jamais en modifiant `.github/rulesets/main.json`.

## Documentation

- **Écrivez en français.** Toute la documentation est en français. Le code,
  ses commentaires, les messages de commit et les titres de PR restent en
  anglais.
- **Rangez-la dans `docs/`**, dans un sous-dossier par domaine
  (`docs/desktop/`, `docs/plugins/`, …). Seule exception : le `README.md`
  d'un dossier, qui reste à côté du code qu'il décrit et renvoie vers `docs/`
  pour les détails.
- **Faites des liens relatifs**, commençant par `./` ou `../`, jamais une URL
  GitHub complète, pour qu'ils marchent dans un fork et hors ligne.
- **Mettez la documentation à jour dans la même PR** que le changement
  qu'elle décrit. Un contrôle de la CI le vérifie.

### Dépannage

Vous avez rencontré un problème et l'avez résolu ? Ajoutez un fichier
Markdown sous [`docs/troubleshooting/`](./docs/troubleshooting/), dans un
sous-dossier par domaine, avec l'**Erreur** (ce que vous avez vu), les
**Occurrences** (dates, environnement), la **Cause** et la **Solution**,
écrit pour quelqu'un qui n'était pas là. Même cause qu'une entrée existante ?
Ajoutez-y plutôt une occurrence. Voir
[`nix/disk-space.md`](./docs/troubleshooting/nix/disk-space.md) pour un
exemple.
