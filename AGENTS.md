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

## Règle stricte : prouver que le travail est terminé

N'annoncez jamais qu'un travail est terminé sans preuve, à donner dans votre
réponse et dans la PR :

1. **Tests : obligatoires, sans exception.** Lancez ceux qui couvrent le
   changement, puis `just ci`, et donnez leur résultat réel. Ne contournez
   jamais un test : ni le sauter, ni le supprimer, ni l'affaiblir, ni utiliser
   `--no-verify`. S'il échoue ou ne peut pas tourner, le travail n'est pas
   terminé : dites-le.
2. **Capture d'écran : dès que le changement se voit dans l'app desktop.**
   Prenez-la avec `just desktop-screenshot`
   ([mode d'emploi](./docs/desktop/headless-screenshot.md)), puis ouvrez
   l'image et vérifiez qu'elle montre bien le résultat attendu. Si elle est
   impossible (app mobile, Windows, macOS, changement invisible), dites
   pourquoi ; cela ne dispense jamais des tests.
