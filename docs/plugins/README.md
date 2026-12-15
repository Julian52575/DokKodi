# Plugins

Un plugin est un petit paquet JavaScript qui ajoute une fonction à DokKodi
sans toucher à son code. Chaque plugin tourne dans son **propre Web Worker**
et ne peut agir qu'à travers l'objet `epikodi`, qui demande tout à l'app (le
*broker*). Le broker vérifie les permissions acceptées par l'utilisateur et
refuse le reste.

Un plugin **possède aussi son interface** : l'app expose des emplacements
nommés (*slots*), et le plugin lui dit *quoi y dessiner* (puis *quoi
changer*). L'app valide cette description et la dessine avec ses propres
composants : le thème et l'accessibilité restent cohérents. Un plugin
n'envoie jamais de HTML.

```
 plugin main.js ──epikodi.fetchJson()──▶ Worker ──postMessage──▶ broker (Plugin.ts)
                                                                   │ permission ? hôte autorisé ?
                                              Rust plugin-http ◀───┘
```

Code : `desktop/src/plugins/` (React/TS) et `desktop/src-tauri/src/plugins/` (Rust).

## Structure d'un paquet

Un `.epkg` est un zip qui contient ces fichiers **à sa racine** :

| Fichier | Requis | Notes |
| ------- | ------ | ----- |
| `manifest.json` | oui | voir plus bas |
| `main.js` | oui, sauf pour les thèmes | un seul fichier, script classique (pas d'`import`) |
| `icon.png` | non | réservé |

Tout autre fichier du zip est ignoré. Chaque fichier est limité à 5 Mo.

## `manifest.json`

| Champ | Type | Notes |
| ----- | ---- | ----- |
| `id` | texte | unique, `a-z 0-9 . -`, 64 caractères max, par exemple `fr.myteam.weather` |
| `name`, `version`, `author`, `description` | texte | affichés à l'utilisateur |
| `type` | `widget` \| `source` \| `metadata` \| `theme` | voir *Types de plugin* |
| `permissions` | liste | parmi `network`, `storage`, `settings`, `ui`, `library.read`, `playback.control`, `playback.events` ; peut être vide |
| `slots` | liste | où le plugin peut dessiner (voir plus bas). Requis avec `ui`, interdit sans |
| `network.hosts` | liste de noms d'hôte | requis pour utiliser `network` ; correspondance exacte, https seulement |
| `theme` | objet | seulement (et obligatoirement) pour `type: "theme"`, voir *Thèmes* |
| `settings` | liste | `{ key, label, type: "text"\|"number"\|"boolean", default }` |

## Permissions

L'utilisateur les voit à l'installation et les accepte ou les refuse. Tout
le reste est refusé.

| Permission | Donne accès à |
| ---------- | ------------- |
| `network` | `epikodi.fetchJson`, seulement pour les hôtes listés dans `network.hosts` |
| `storage` | `epikodi.storage.get/set`, privé au plugin |
| `settings` | `epikodi.settings.get()` |
| `ui` | `epikodi.ui.*`, seulement dans les slots listés dans `slots` |
| `library.read` | `epikodi.library.query()` : titres, genres et années de la bibliothèque de l'utilisateur (jamais l'emplacement des fichiers) |
| `playback.control` | `epikodi.player.pause/resume/stop/seek()` |
| `playback.events` | le hook `onPlaybackEvent` et `epikodi.player.state()` |

Une **mise à jour** qui demande une nouvelle permission, un nouvel hôte ou un
nouveau slot ne démarre pas tant que l'utilisateur n'a pas de nouveau
accepté. Une mise à jour aux mêmes permissions démarre directement.

## Types de plugin

| Type | L'app appelle | Réponse (validée par l'app) |
| ---- | ------------- | --------------------------- |
| `widget` | rien : il dessine avec `epikodi.ui` | |
| `source` | `search(query)` | liste de `{ id, title, year?, streamUrl, license, poster?, credit? }`. **`license` est obligatoire** (contenus légaux uniquement) ; `streamUrl` doit être en https sur un hôte de `network.hosts` ; `poster` doit être une image intégrée (utilisez `epikodi.fetchImage`). 20 résultats max. |
| `metadata` | `getMetadata({ title, year?, kind })` | `{ title, overview?, poster?, cast[], genres[], rating?, runtime?, credit? }` ou `null`. Les fournisseurs sont interrogés dans l'ordre, la première réponse utile gagne. |
| `theme` | rien : ce n'est que des données | voir *Thèmes* |

Tout plugin peut aussi implémenter `onPlaybackEvent(event)` (avec
`playback.events`), `onAction(action, value)` et `onSettingsChanged()`. Un
plugin `source` ou `metadata` n'a en général besoin que de `network`. Si une
source est indisponible, l'app le signale et affiche quand même les résultats
des autres.

Côté app, cela vit dans `loader.ts` (`searchSources`, `resolveMetadata`,
`emitPlaybackEvent`), utilisé par `SourcesPanel.tsx`.

## Slots

| Slot | Emplacement |
| ---- | ----------- |
| `header.left`, `header.right` | la barre du haut, à gauche et à droite du titre |
| `home.top`, `home.main`, `home.bottom` | l'écran d'accueil (`home.main` est une grille de 2 colonnes) |
| `footer` | le bas de la page |

Pour ajouter un slot : ajoutez-le à `SLOTS` dans
`desktop/src/plugins/types.ts` et placez un `<Slot name="..." />` dans la mise
en page (`App.tsx`). Rien d'autre ne change.

## Dessiner : `epikodi.ui`

```js
// Replace everything this plugin shows in a slot
epikodi.ui.set("header.left", {
  type: "stack", direction: "row", align: "center", gap: 2,
  children: [
    { type: "icon", name: "sun", size: "lg", tone: "primary", label: "Ensoleillé" },
    { type: "text", id: "temp", text: "21 °C", bold: true },
  ],
});

// Change ONE component (found by its id), keep the rest
epikodi.ui.update("header.left", "temp", { text: "22 °C" });

// Remove what this plugin shows in the slot
epikodi.ui.remove("header.left");
```

Vous pouvez les appeler au chargement et quand vous voulez (un minuteur, une
réponse réseau, un bouton). Quand votre plugin s'arrête, plante ou est
désactivé, ce qu'il a dessiné disparaît. 30 appels par seconde au maximum.

### Composants

| `type` | Props (toutes optionnelles sauf en gras) |
| ------ | ---------------------------------------- |
| `stack` | `direction` `"row"\|"column"`, `gap` 0-6, `align` `start\|center\|end`, `justify` `start\|center\|end\|between`, `wrap`, `card` (boîte encadrée), `children` |
| `text` | **`text`**, `size` `sm\|md\|lg\|xl`, `tone`, `bold` |
| `icon` | **`name`** (voir la liste), `size`, `tone`, `label` |
| `image` | **`src`** (un `data:image/png\|jpeg\|webp\|gif\|svg+xml;base64,...` intégré), `alt`, `width` (8-256) |
| `button` | **`label`**, **`action`**, `value`, `icon` |
| `list` | `columns` 1-4, `label`, **`items`** : jusqu'à 20 `{ title, subtitle?, image?, action, value? }`. Les flèches passent d'un élément à l'autre (un seul arrêt de tabulation), Entrée active |
| `input` | **`id`**, **`label`**, **`action`**, `placeholder`, `value`. Entrée envoie le texte à `onAction(action, text)` |
| `progress` | **`value`** de 0 à 1, **`label`** |

Chaque composant accepte aussi `id` (pour le cibler avec `ui.update`) et
`label` (son nom accessible). `tone` vaut `default muted primary success
warning danger` : les couleurs viennent du thème de l'app, il n'y a pas de CSS
libre.

Icônes : `sun cloud-sun cloud cloud-rain cloud-drizzle cloud-snow cloud-lightning cloud-fog moon wind
thermometer droplets clock timer calendar music film tv play pause star heart bell wifi wifi-off
volume info warning check x refresh settings`.

Accessibilité : une `icon` sans `label` est décorative et cachée aux lecteurs
d'écran ; donnez un `label` quand elle porte une information (une icône ne
doit jamais être le seul moyen de savoir quelque chose). Donnez un `alt` à
chaque `image`. Les boutons sont de vrais boutons, accessibles au clavier.

Tout ce qui ne rentre pas dans le cadre (type inconnu, valeur invalide, image
distante, trop profond, plus de 80 composants, textes coupés à 300
caractères) est **ignoré**, pas affiché. Un `ui.update` avec un patch invalide
est **refusé** (une erreur), le nœud n'est pas supprimé.

## Hooks et autres API

Enregistrez les hooks une fois, au chargement :

```js
epikodi.register({
  onAction(action, value) { /* a button, list item or input with this `action` was used */ },
  onSettingsChanged() { /* the user saved new settings: redraw */ },
  onPlaybackEvent(e) { /* { kind: "play"|"pause"|"resume"|"stop"|"ended"|"seek", title?, position } */ },
  // source plugins:   search(query)
  // metadata plugins: getMetadata({ title, year, kind })
});
```

| API (appelée par le plugin) | Demande | Notes |
| --------------------------- | ------- | ----- |
| `epikodi.fetchJson(url)` | `network` | https, hôte autorisé, **pas de redirection**, 2 Mo max (refusé avant le téléchargement quand le serveur annonce plus), les erreurs HTTP lèvent une exception |
| `epikodi.fetchImage(url)` | `network` | mêmes règles, image/png, jpeg, webp ou gif, 300 Ko max ; renvoie une URI `data:` à utiliser dans `ui` ou dans un résultat |
| `epikodi.storage.get(key)` / `set(key, value)` | `storage` | valeurs texte, 100 000 caractères max |
| `epikodi.library.query({ kind?, text?, limit? })` | `library.read` | 50 éléments max `{ id, title, kind, year }` |
| `epikodi.player.pause()` / `resume()` / `stop()` / `seek(seconds)` | `playback.control` | |
| `epikodi.player.state()` | `playback.events` | `{ status, title, position }`, jamais l'adresse du flux |
| `epikodi.settings.get()` | `settings` | valeurs par défaut du manifest, remplacées par celles de l'utilisateur |

`setTimeout` et `setInterval` fonctionnent (c'est ainsi qu'un plugin se
rafraîchit). `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`,
`indexedDB` et les autres API d'E/S directes n'existent pas dans le worker.
Votre code tourne dans sa propre portée : nommez vos variables comme vous
voulez.

## Thèmes

Un thème est un paquet qui ne contient **qu'un manifest** (pas de `main.js`,
pas de permission, pas de slot, pas de réseau) :

```json
{
  "id": "fr.myteam.theme-night", "name": "Night", "version": "1.0.0", "author": "Me",
  "description": "A dark theme.", "type": "theme", "permissions": [],
  "theme": {
    "font": "rounded", "scale": 1.25, "homeLayout": "list",
    "colors": { "background": "#0b1220", "foreground": "#f5f7fa", "card": "#141c2e",
                "primary": "#5eead4", "primaryForeground": "#04201c", "muted": "#1e293b",
                "mutedForeground": "#c0cad8", "border": "#3b4a63", "destructive": "#ff8a80" }
  }
}
```

- `font` : `sans`, `serif`, `mono` ou `rounded` (polices système, rien n'est téléchargé).
- `scale` : multiplicateur de la taille du texte, de 0,9 à 1,6.
- `homeLayout` : `grid` (2 colonnes), `list` (1) ou `wide` (3).
- `colors` : les neuf, en `#rgb` ou `#rrggbb` uniquement.
- **La lisibilité est vérifiée à l'installation** (WCAG 2.2 AA) : le texte
  sur son fond demande un contraste de 4,5:1, les boutons et accents 3:1. Un
  thème en dessous est refusé, avec le ratio mesuré.

L'utilisateur change de thème dans *Thèmes* ; il s'applique immédiatement
(variables CSS) et est mémorisé. Deux thèmes sont livrés dans `plugins/` :
`theme-salon-sombre` et `theme-clair-contraste`.

## Services de bibliothèque et de lecture

`library.read`, `playback.*` et `onPlaybackEvent` passent par deux interfaces
dans `desktop/src/plugins/services.ts` (`LibraryService`, `PlayerService`).
Aujourd'hui, elles ont une **implémentation en mémoire** qui garde l'état et
envoie les événements, mais ne lit rien. Quand la vraie bibliothèque et le
vrai lecteur (libmpv…) existeront, implémentez les deux mêmes interfaces et
appelez `setServices({ library, player })` : aucun plugin ne change. Contrat à
respecter : mettre l'état à jour **avant** d'émettre l'événement.

## Catalogue local

*Parcourir un catalogue…* permet à l'utilisateur de choisir un dossier de
fichiers `.epkg` (par exemple `plugins/dist/`). L'app les liste (nom,
version, type, description ; les paquets invalides ne sont pas proposés) et
installe celui choisi, avec la même étape de permissions qu'une installation
depuis un fichier.

## Tutoriel : votre premier plugin

1. Créez `plugins/hello/manifest.json` :

   ```json
   {
     "id": "fr.myteam.hello", "name": "Hello", "version": "1.0.0", "author": "Me",
     "description": "Says hello on the home screen.", "type": "widget",
     "main": "main.js", "permissions": ["settings", "ui"], "slots": ["home.main"],
     "settings": [{ "key": "name", "label": "Name", "type": "text", "default": "world" }]
   }
   ```

2. Créez `plugins/hello/main.js` :

   ```js
   let clicks = 0;

   async function draw() {
     const { name } = await epikodi.settings.get();
     epikodi.ui.set("home.main", {
       type: "stack", card: true, direction: "column", gap: 2,
       children: [
         { type: "text", id: "msg", text: `Hello, ${name}!`, size: "lg", bold: true },
         { type: "button", label: "Click me", action: "click", icon: "star" },
       ],
     });
   }

   epikodi.register({
     onAction(action) {
       if (action === "click") epikodi.ui.update("home.main", "msg", { text: `Clicked ${++clicks} times` });
     },
     onSettingsChanged: draw,
   });

   draw();
   ```

3. `just plugins-pack` construit `plugins/dist/hello.epkg`.
4. Dans l'app : **Installer une extension…**, choisissez le fichier,
   acceptez les permissions. La carte apparaît. Cliquez sur le bouton : seul
   le texte change. Utilisez **Réglages** pour changer `name` : pas besoin de
   redémarrer.

Voir `plugins/meteo` (icône en haut à gauche + carte + cache hors ligne) et
`plugins/horloge` (une horloge qui met à jour un seul nœud) pour des exemples
complets.

## Cycle de vie

| Action | Ce qui se passe |
| ------ | --------------- |
| Installer | le zip est vérifié, décompressé dans `<app data>/plugins/<id>`, **pas lancé** |
| Accepter | les permissions et hôtes acceptés sont enregistrés ; le plugin démarre |
| Désactiver | le consentement est retiré et le worker est arrêté |
| Thème | pas de consentement, rien ne tourne : *Utiliser* l'applique, désinstaller le thème actif rétablit celui par défaut |
| Mettre à jour | installer le nouveau `.epkg` ; voir la règle plus haut |
| Désinstaller | worker arrêté ; dossier, consentement, réglages et données stockées supprimés |

L'app envoie un ping à chaque plugin toutes les 2 s. Un plugin qui manque 3
pings d'affilée (un `while (true) {}` n'importe où dans son code, même quand
personne ne l'appelle) voit son worker arrêté et son interface effacée ; l'app
continue de tourner et affiche un message. Le compte des pings ne dépend pas
de l'horloge : un portable en veille ne tue rien. Un hook qui prend plus de
**10 s** (un réseau lent, par exemple) fait seulement échouer cet appel : le
plugin continue de tourner.

## Plugins livrés dans `plugins/`

| Dossier | Type | Ce qu'il affiche |
| ------- | ---- | ---------------- |
| `source-archive` | source | des films sous licence Creative Commons ou du domaine public, depuis archive.org |
| `metadata-wikipedia` | metadata | résumé et affiche depuis Wikipédia (sans clé d'API) |
| `veille` | widget (service) | minuteur de mise en veille : lit les événements de lecture, met le lecteur en pause |
| `meteo`, `horloge` | widget | icône + carte, et une horloge minimale |
| `theme-salon-sombre`, `theme-clair-contraste` | theme | deux apparences complètes et interchangeables |

Les appels à archive.org et Wikipédia sont couverts par des tests avec des
fixtures de type enregistrement ; ils n'ont **pas été lancés contre les vrais
services** depuis l'environnement de développement : vérifiez-les une fois à
la main.

## Tester le filet de sécurité

`just plugins-pack` construit aussi des plugins qui se comportent mal exprès :

- `test-evil-loop` : se fige pour toujours au chargement. Attendez-vous à un
  message « ne répond plus (gelée) » après ~8 s.
- `test-evil-net` : appelle un hôte qu'il n'a pas déclaré. Attendez-vous à
  « Refused as expected ».
- `test-evil-ui` : dessine hors de son slot, injecte du HTML, charge une image
  distante. Attendez-vous à une carte avec 3 lignes de texte brut, rien dans
  l'en-tête, aucune image.

## Modèle de sécurité

Défense en profondeur, de la plus forte à la plus faible :

1. **Rust** : le paquet est validé avant toute écriture (manifest d'abord,
   seulement `manifest.json`/`main.js`/`icon.png`, tailles plafonnées, pas de
   chemins `../`) ; l'ancienne version n'est remplacée qu'une fois la nouvelle
   entièrement écrite.
2. **Broker** (`Plugin.ts`) : chaque requête est vérifiée contre les
   permissions acceptées et les hôtes du manifest. Les méthodes inconnues
   sont refusées, même si un plugin forge le message.
3. **CSP** (`tauri.conf.json`) : `connect-src` n'a aucun hôte externe, et un
   worker blob en hérite : un plugin qui trouverait un `fetch` serait quand
   même bloqué.
4. **Sandbox** (`sandbox.ts`) : les API d'E/S directes sont retirées du worker.
5. **Les réponses sont validées** (`hooks.ts`, `theme.ts`, `ui/nodes.ts`) : un
   résultat de source demande une licence et un flux sur un hôte déclaré, un
   thème doit être lisible, les images doivent être intégrées (pas d'URL
   distante).
6. **Validation de l'interface** (`ui/nodes.ts`) : les composants d'un plugin
   sont vérifiés contre un vocabulaire fixe (pas de HTML, pas de CSS, pas
   d'images distantes, limites de taille et de profondeur) avant que React ne
   les dessine. Un plugin ne peut dessiner que dans les slots qu'il a déclarés
   et que l'utilisateur a acceptés.

Limites connues, à garder en tête :

- Un Worker peut être arrêté sur un délai, mais sa **mémoire** n'est pas
  plafonnée. Une vraie limite demanderait un moteur JS embarqué côté Rust
  (par exemple QuickJS).
- Le broker et le consentement (`localStorage`) vivent dans la webview, à
  côté de l'interface. L'appel réseau lui-même passe par Rust, mais la
  vérification de l'hôte se fait en JS.
- `capabilities/default.json` autorise la webview à appeler n'importe quel
  `https://*` via `plugin-http` ; seul le broker restreint cela par plugin.
- La bibliothèque et le lecteur sont des substituts en mémoire (voir
  *Services de bibliothèque et de lecture*).
- Un plugin ne peut pas encore ajouter d'écrans entiers ni d'entrées de menu,
  seulement remplir les slots.
