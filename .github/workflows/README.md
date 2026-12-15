# Workflows

All workflows follow the same hardening: actions pinned to a commit SHA
(`# vX.Y.Z` comment, maintained with `pin-github-action`), least-privilege
`permissions:`, `timeout-minutes`, `step-security/harden-runner`,
`persist-credentials: false`, and no `${{ … }}` inside `run:`. Background:
[GitHub's security hardening guide](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions).

| Workflow | Does |
| -------- | ---- |
| `ci.yml` | on a PR, only the jobs whose files changed run (see [CONTRIBUTING.md](../../CONTRIBUTING.md)); flake evaluation, lint + type-check + build of each app, `cargo fmt`/`clippy`/`test` on the Tauri crate, actionlint, zizmor, [osv-scanner](https://google.github.io/osv-scanner/) dependency audit; all gated by the single `ci-required` job |
| `ci-sast.yml` | [CodeQL](https://codeql.github.com/docs/) always, [SonarQube Cloud](https://docs.sonarsource.com/sonarqube-cloud/) when its token is set; see [`.sast/README.md`](../../.sast/README.md) |
| `check-conventional-commit-pr-title.yml` | PR title is a Conventional Commit (advisory, not required) |
| `openssf-scorecard.yml` | weekly [OpenSSF Scorecard](https://scorecard.dev/); results go to the `openssf-update` branch and an issue with a one-click PR link. The README badge reads the merged result from `main`. |
| `release-please.yml` | keeps a [release-please](https://github.com/googleapis/release-please) Release PR open; merging it tags and publishes the release |
| `release-to-installer.yml` | on release: builds the installers and attaches them to the release that triggered it |
| `make-pr-draft.yml` | opt-in (`MAKE_PR_DRAFT=true` variable): new PRs start as drafts |
| `notify-discord-review-requested.yml` | opt-in (`DISCORD_WEBHOOK_URL` secret): posts review requests to a Discord channel |

`.github/actions/setup-devshell` installs Nix and caches the store in the
GitHub Actions cache (no account needed).

## Secrets and variables

| Name | Kind | Needed for |
| ---- | ---- | ---------- |
| `RELEASE_PLEASE_GITHUB_TOKEN` | secret, **required** | `release-please.yml`: fine-grained PAT or GitHub App token with *Contents* and *Pull requests* read/write. The built-in token is not used on purpose: releases it creates do not trigger `release-to-installer.yml`. |
| `SONARQUBE_TOKEN` | secret | the SonarQube job; skipped when unset |
| `SAST_REPORT_TOKEN` | secret | committing SAST reports to `main`; needs a ruleset bypass |
| `DISCORD_WEBHOOK_URL` | secret | Discord review notifications |
| `MAKE_PR_DRAFT` | variable | `true` makes new PRs drafts |
