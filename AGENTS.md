# Instructions pour les agents

DokKodi est un dépôt unique contenant deux applications : `desktop/`, une
application desktop native (Tauri 2 : frontend React + Vite + Tailwind, backend
Rust), et `mobile/`, une application Android (Expo / React Native + NativeWind).

Lire [README.md](README.md) et [CONTRIBUTING.md](CONTRIBUTING.md) avant toute
modification ; ils font foi. Les règles strictes :

- **Conventional Commits** pour chaque commit et titre de PR :
  `<type>[(scope)][!]: description`, sujet en minuscules, sans point final.
  Scopes utiles : `desktop`, `mobile`, `ci`, `nix`.
- **Commits signés et signed-off** : `git commit -s` avec la signature
  configurée ; le hook `commit-msg` rejette tout le reste.
- La liste des types de commit existe à la fois dans
  `.githooks/check-conventional-commit-msg` et
  `.github/workflows/check-conventional-commit-pr-title.yml` ; les garder
  identiques. Les labels posés par les workflows (`openssf`, `auto-update`) ne
  s'ajoutent pas à la main ; décrire tout nouveau label dans CONTRIBUTING.md.
- **Lier l'issue** qu'une PR résout (`Closes #NNN` dans la description).
  Brancher depuis `main` ; ne jamais pousser sur `main`.
- **Workflows** (`.github/`) :
  - épingler chaque action à un SHA de commit complet avec un commentaire
    `# vX.Y.Z` correspondant (`pin-github-action` s'en charge) ;
  - `permissions:` minimales au niveau du workflow, élargies par job
    uniquement si nécessaire ;
  - `timeout-minutes` sur chaque job, `step-security/harden-runner` en
    première étape de chaque job, `persist-credentials: false` sur chaque
    checkout ;
  - ne jamais développer `${{ … }}` dans `run:` — passer par `env:` ;
  - rendre un nouveau job obligatoire en l'ajoutant à `ci-required.needs`
    dans `ci.yml`, jamais en modifiant `.github/rulesets/main.json`.
  - Lancer `just lint-workflows` (actionlint, zizmor, schéma) avant de committer.
- **Les outils** viennent du shell de dev Nix (`nix develop`).
- **Toujours épingler la dernière release binaire précompilée ; ne jamais
  dépendre de nixpkgs ni compiler.** `nix develop` ne doit que télécharger.
  Un outil va dans son propre `nix/<tool>.nix`, listé dans `nix/tools.nix`,
  épinglé à la **dernière release** publiée en binaire précompilé par l'amont
  (Node.js, Rust, le JDK Temurin, les outils en ligne de commande Android,
  just, jq, …), avec un hash par plateforme et un commentaire expliquant
  comment le mettre à jour. À défaut, dans cet ordre : un paquet officiel (une
  wheel PyPI), puis le build le plus récent sur `cache.nixos.org`
  (nixpkgs-unstable) avec sa version vérifiée, et seulement si l'amont ne
  fournit aucun binaire. Ne jamais surcharger la source d'un paquet nixpkgs :
  cela compile sur chaque machine. Les seules choses prises directement dans
  nixpkgs sont les bibliothèques sans binaire amont (les bibliothèques Linux
  de Tauri) et le wrapper de compilateur de `mkShell`.
- **Les lockfiles** (`desktop/package-lock.json`, `mobile/package-lock.json`,
  `desktop/src-tauri/Cargo.lock`) sont commités ; la CI installe avec `npm ci`.
- **Pas de scripts spécifiques à un OS** : les scripts utilitaires sont en
  Python 3 (bibliothèque standard uniquement), pas en shell, pour tourner sous
  Linux, macOS et Windows. Les recettes du `justfile` restent sur une ligne.
- **Les secrets** ne vont jamais dans git. Les nouvelles variables vont dans
  `.env.example` avec une valeur factice sûre ; les valeurs `change-me-*` sont
  générées par le shell.
- **Les commentaires** restent courts et expliquent pourquoi, pas quoi. Les
  nouveaux commentaires sont en français ; les commentaires existants en
  anglais restent tels quels.
- Consigner les incidents et leurs correctifs sous
  `docs/troubleshooting/<area>/` (voir CONTRIBUTING.md).
- **La documentation est en français** : tous les fichiers Markdown et le
  modèle de PR. Le code, les commits et les titres de PR
  restent en anglais.
- Les commits assistés par IA portent un trailer `Co-Authored-By:` nommant
  l'assistant.
