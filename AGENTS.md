# Agent instructions

DokKodi is one repository with two apps: `desktop/`, a native desktop app
(Tauri 2: React + Vite + Tailwind frontend, Rust backend), and `mobile/`, an
Android app (Expo / React Native + NativeWind).

Read [README.md](./README.md) and [CONTRIBUTING.md](./CONTRIBUTING.md) before
changing anything; they are the source of truth and every rule in them
applies to you. In particular:

- Never push to `main`; branch from it and link the issue a PR resolves
  (`Closes #NNN`).
- Commit with `git commit -s` and signing configured; the `commit-msg` hook
  rejects anything else.
- Run `just ci` before proposing a PR.
- Add a `Co-Authored-By:` trailer naming the assistant to every commit.
