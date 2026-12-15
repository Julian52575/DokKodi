# Contributing

Nothing reaches `main` except through a pull request that closes an issue.
Set up the dev shell with the README's
[Quick start for collaborators](./README.md#quick-start-for-collaborators),
then follow the rules below and the [Code of Conduct](./CODE_OF_CONDUCT.md).

## From idea to release

```mermaid
flowchart LR
    ISSUE["Issue"] --> BRANCH["Branch"] --> PR["Pull request"]
    PR -- "checks green + 1 approval + squash" --> MAIN["main"]
    MAIN -- "merge the Release PR" --> RELEASE["Release"]
```

### 1. Issue

Open one with a form (Feature, Bug, R&D or Debt). To report a vulnerability,
use the private security advisory linked from the *New issue* page, never a
public issue.

### 2. Branch and commits

- Branch from `main` (`feat/add-settings-page`, `42-fix-window-crash`); never
  push to `main`, and rebase rather than merge `main` in.
- **Commit messages and PR titles are
  [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/#summary)**:
  `<type>[(scope)][!]: description`, lower-case, no trailing period, for
  example `feat(mobile): add a settings screen`. Types: `feat fix docs style
  refactor perf test build ci chore revert`; scopes: `desktop`, `mobile`,
  `ci`, `nix`, `docs`.
  The type sets the next version: `fix` is a patch, `feat` a minor, `!` or a
  `BREAKING CHANGE:` footer a major. Other types don't release.

- **Commits must be signed off** (`git commit -s`) and **signed**. One-time SSH
  signing setup, then add the key on GitHub as a *Signing Key*
  ([docs](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification)):

  ```bash
  git config --global gpg.format ssh
  git config --global user.signingkey ~/.ssh/id_ed25519.pub
  git config --global commit.gpgsign true
  ```

- **Recommended**: mark unfinished or suspicious code with a codetag, in every language:
  `TAG: what is left`, for example
  `// TODO: detect WebView2 crashes on Windows`.
  Use `TODO` for missing work, `FIXME` for a known bug, `HACK` for a workaround, `XXX`
  for risky code and `NOTE` for a warning; name the issue in the text when
  there is one. A fixed format keeps them easy to find with `grep`.

The `commit-msg` hook checks all of this locally. See [signing key](https://docs.github.com/en/authentication/managing-commit-signature-verification/telling-git-about-your-signing-key) for more information.

### 3. Pull request

- Fill in the template and link the issue with `Closes #NNN`. The PR title
  becomes the squash commit on `main`.
- It needs 1 approval, every thread resolved, and the single required check
  `ci-required` green on a branch up to date with `main`.

### **Reading the CI feedback.**

Open the run's **Summary** page (the *Details*
link on a check, then *Summary*). Every job writes a short result there, so
you don't need the logs to see what happened:

- **Which jobs run** lists what the PR touched and what was skipped.
- Each job has a one-line verdict (✅ passed, ❌ failed, ⚪ skipped); the test jobs add their test counts and coverage.  
1. Mandatory jobs failure must be fixed.  
2. Non-Mandatory jobs failure must be verified case-by-case, such as the collaborator rule's "documentation update" check. Reviewers are charged with looking into it. 
2. Do not worry about skipped job.
- **CI result** is the table behind `ci-required`.

Only jobs whose files changed run on a PR; `ci-required` accepts a skip but
never a failure. A change to `ci.yml`, a push to `main` and a manual run check
everything.

| Job | Runs when the PR touches | Reproduce locally |
| --- | ------------------------ | ----------------- |
| `node` (desktop) | `desktop/` outside `src-tauri/` | `just desktop-check` |
| `node` (mobile) | `mobile/` | `just mobile-check` |
| `rust` (desktop) | `desktop/src-tauri/` or any `*.rs` | `just desktop-check` |
| `devshell` | `flake.nix`, `flake.lock`, `nix/`, `justfile`, `.env.example` | `nix flake check --no-build` |
| `workflow-lint`, `zizmor` | `.github/` | `just lint-workflows` |
| `dependencies-audit` | a `package-lock.json` or `Cargo.lock` | bump the dependency |

Also on every PR: `conventional-title` (advisory: ensure the title is a Conventional
Commit), and  `ci-sast-required` (external tools audit: CodeQL, SonarQube; see
[`.sast/README.md`](.sast/README.md)).

### 4. Release

Never by hand. release-please keeps a Release PR open with the next version
and changelog; merging it tags the release, and `release-to-installer.yml`
attaches `DokKodi-Desktop-linux-amd64.deb`, `DokKodi-Desktop-windows-x64.msi`
and `DokKodi-Remote-android-universal.apk` to it.

## Code rules

- **Tooling** comes from the Nix dev shell. Each tool lives in its own
  `nix/<tool>.nix`, listed in `nix/tools.nix`, pinned to the latest release
  that upstream publishes as a **prebuilt binary**, with a hash per platform
  and a comment saying how to bump it: `nix develop` must only download,
  never compile. Fall back, in order, to an official package (a PyPI wheel),
  then to the newest `cache.nixos.org` build with its version asserted. Take
  from nixpkgs directly only libraries with no upstream binary (Tauri's Linux
  libraries, GStreamer, Mesa), and never override a nixpkgs package's source.
- **Lockfiles** (`desktop/package-lock.json`, `mobile/package-lock.json`,
  `desktop/src-tauri/Cargo.lock`) are committed; CI installs with `npm ci`.
- **No OS-specific scripts**: helper scripts are Python 3 (standard library
  only), so they run on Linux, macOS and Windows. `justfile` recipes stay
  one-liners.
- **Secrets** never go in git. A new variable goes in `.env.example` with a
  safe placeholder; `change-me-*` values are generated by the dev shell.
- **AI-assisted commits** carry a `Co-Authored-By:` trailer naming the
  assistant, and are reviewed line by line before the PR.

### Workflows

In `.github/`, run `just lint-workflows` (actionlint, zizmor, schema) before
committing, and:

- pin every action to a full commit SHA with a matching `# vX.Y.Z` comment
  (`pin-github-action` does this);
- give least-privilege `permissions:` at workflow level, widened per job only
  where needed;
- set `timeout-minutes` on every job, make `step-security/harden-runner` each
  job's first step, and use `persist-credentials: false` on every checkout;
- never expand `${{ … }}` inside `run:`; pass it through `env:`;
- make a new job mandatory by adding it to `ci-required.needs` in `ci.yml`,
  never by editing `.github/rulesets/main.json`.

## Documentation

- **Write in French.** Every document is in French. Code, code comments,
  commit messages and PR titles stay in English.
- **Put it in `docs/`**, in a subfolder per area (`docs/desktop/`,
  `docs/plugins/`, …). The only exception is a folder's `README.md`, which
  stays next to the code it describes and links to `docs/` for the details.
- **Link with relative paths** starting with `./` or `../`, never a full
  GitHub URL, so links work in forks and offline.
- **Update the docs in the same PR** as the change they describe. A ci check verifies it.

### Troubleshooting

Hit a problem and solved it? Add a Markdown file under
[`docs/troubleshooting/`](docs/troubleshooting/), in a subfolder per area,
with the **Error** (what you saw), **Occurrences** (dates, environment),
**Cause** and **Solution**, written for someone who wasn't there. Same cause
as an existing entry? Add an occurrence to it instead. See
[`nix/disk-space.md`](docs/troubleshooting/nix/disk-space.md) for an example.
