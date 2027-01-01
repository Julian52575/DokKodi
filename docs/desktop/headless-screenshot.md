# Capturer l'app desktop sans écran

`just desktop-screenshot` construit l'app, la lance sur un écran virtuel, agit
sur la page et enregistre un PNG. Un agent, ou un humain sans session
graphique, peut ainsi vérifier un changement dans la vraie app. Linux et WSL
uniquement, dans le shell Nix.

```bash
just desktop-screenshot home.png
```

Lire une vidéo du [NAS de dev](../../nas/README.md) :

```bash
just nas-up
just desktop-screenshot gumball.png \
  --click "Ajouter la source" --wait-text "DLNA valide" \
  --click gumball_1 --wait-video 1
```

![L'app desktop lit gumball_1 depuis le NAS de dev](./headless-screenshot.png)

## Étapes

Elles s'exécutent dans l'ordre donné. Chacune attend sa cible, au plus
`--timeout` secondes (20 par défaut).

| Option | Rôle |
| ------ | ---- |
| `--click LIBELLÉ` | clique un bouton ou un lien |
| `--fill "LIBELLÉ=TEXTE"` | remplace le contenu d'un champ |
| `--wait-text TEXTE` | attend que la page affiche un texte |
| `--wait-video SECONDES` | attend qu'une vidéo en lecture ait dépassé ce temps ; échoue si elle ne se lit pas |

Le libellé est le texte ou l'`aria-label` de l'élément. Une correspondance
exacte l'emporte (`gumball_1` ne touche pas `gumball_10`) ; un libellé ambigu
est une erreur. Chaque lancement affiche les boutons et les champs de la page :
de quoi écrire l'étape suivante. `--size 800x600` change la taille de la
fenêtre.

En cas d'échec, la commande renvoie un code non nul et enregistre l'état de la
page dans `<nom>-failed.png`.

## Fonctionnement

[`scripts/desktop_screenshot.py`](../../scripts/desktop_screenshot.py) démarre
Xvfb, puis `WebKitWebDriver` (livré avec WebKitGTK), qui lance l'app et la
pilote. La capture contient la page, sans la barre de titre de la fenêtre.

- **Profil vierge** à chaque lancement : aucune source ni aucun plugin
  enregistré, et les vôtres ne sont pas touchés.
- **Pas de conflit** avec une app déjà ouverte : le port de l'API d'appairage
  est choisi au hasard.
- **Écran à 96 ppp** : à une autre densité, WebKit agrandit la page et les clics
  tombent à côté des petits boutons.
- **Pas de son** sur vos haut-parleurs.
- Pour relancer sans reconstruire :
  `python3 scripts/desktop_screenshot.py home.png`.
