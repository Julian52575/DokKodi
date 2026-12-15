# Instructions pour les agents

DokKodi est un dépôt qui contient deux apps : `desktop/`, une app desktop
native (Tauri 2 : interface React + Vite + Tailwind, backend Rust), et
`mobile/`, une app Android (Expo / React Native + NativeWind).

Lisez [README.md](./README.md) et [CONTRIBUTING.md](./CONTRIBUTING.md) avant
de modifier quoi que ce soit ; ils font référence, et chacune de leurs règles
s'applique à vous. En particulier :

- Ne poussez jamais sur `main` ; partez de `main` et liez l'issue que résout
  la PR (`Closes #NNN`).
- Commitez avec `git commit -s` et la signature configurée ; le hook
  `commit-msg` refuse tout le reste.
- Lancez `just ci` avant de proposer une PR.
- Ajoutez à chaque commit un trailer `Co-Authored-By:` qui nomme l'assistant.
