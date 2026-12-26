# Workflows

Tous les workflows suivent le même durcissement : actions épinglées à un SHA
de commit (commentaire `# vX.Y.Z`, maintenu avec `pin-github-action`),
`permissions:` minimales, `timeout-minutes`, `step-security/harden-runner`,
`persist-credentials: false`, et aucun `${{ … }}` dans `run:`. Contexte :
[le guide de durcissement de GitHub](https://docs.github.com/fr/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions).

| Workflow | Rôle |
| -------- | ---- |
| `ci.yml` | sur une PR, seuls les jobs dont les fichiers ont changé tournent (voir [CONTRIBUTING.md](../../CONTRIBUTING.md)) ; évaluation du flake, lint + vérification des types + build de chaque app, `cargo fmt`/`clippy`/`test` sur le crate Tauri, actionlint, zizmor, audit des dépendances par [osv-scanner](https://google.github.io/osv-scanner/) ; le tout regroupé derrière le seul job `ci-required` |
| `ci-sast.yml` | [CodeQL](https://codeql.github.com/docs/) toujours, [SonarQube Cloud](https://docs.sonarsource.com/sonarqube-cloud/) quand son token est défini ; voir [`.sast/README.md`](../../.sast/README.md) |
| `check-contributing-rules.yml` | un job indicatif (non requis) par règle de [CONTRIBUTING.md](../../CONTRIBUTING.md) : titre de la PR, description, documentation à jour, liens |
| `openssf-scorecard.yml` | [OpenSSF Scorecard](https://scorecard.dev/) chaque semaine ; les résultats vont sur la branche `openssf-update` et dans une issue avec un lien de PR en un clic. Le badge du README lit le résultat fusionné sur `main`. |
| `release-please.yml` | garde ouverte une PR de release [release-please](https://github.com/googleapis/release-please) ; la fusionner crée le tag et publie la release |
| `release-to-installer.yml` | à chaque release : construit les installateurs et les attache à la release qui l'a déclenché |
| `make-pr-draft.yml` | optionnel (variable `MAKE_PR_DRAFT=true`) : les nouvelles PR démarrent en brouillon |
| `notify-discord-review-requested.yml` | optionnel (secret `DISCORD_WEBHOOK_URL`) : publie les demandes de review dans un salon Discord |

`.github/actions/setup-devshell` installe Nix et met le store en cache dans
le cache GitHub Actions (sans compte).

## Secrets et variables

| Nom | Type | Utile pour |
| --- | ---- | ---------- |
| `RELEASE_PLEASE_GITHUB_TOKEN` | secret, **requis** | `release-please.yml` : PAT fine-grained ou token de GitHub App avec *Contents* et *Pull requests* en lecture/écriture. Le token intégré n'est pas utilisé exprès : les releases qu'il crée ne déclenchent pas `release-to-installer.yml`. |
| `SONARQUBE_TOKEN` | secret | le job SonarQube ; sauté s'il n'est pas défini |
| `SAST_REPORT_TOKEN` | secret | commiter les rapports SAST sur `main` ; demande un contournement du ruleset |
| `DISCORD_WEBHOOK_URL` | secret | les notifications de review sur Discord |
| `MAKE_PR_DRAFT` | variable | `true` crée les nouvelles PR en brouillon |
