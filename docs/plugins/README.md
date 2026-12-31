# Plugins

Un plugin est un petit paquet JavaScript qui ajoute une fonction à DokKodi
sans toucher à son code. Chaque plugin tourne dans son **propre moteur QuickJS** ([ADR 0002](../adr/0002-plugin-quickjs.md))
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
| `epikodi.fetchJson(url)` | `network` | https, hôte autorisé, adresses publiques seulement, **pas de redirection**, 2 Mo max (coupé pendant le téléchargement), les erreurs HTTP lèvent une exception |
| `epikodi.fetchImage(url)` | `network` | mêmes règles, image/png, jpeg, webp ou gif (pas de SVG), 300 Ko max ; renvoie une URI `data:` à utiliser dans `ui` ou dans un résultat |
| `epikodi.storage.get(key)` / `set(key, value)` / `remove(key)` | `storage` | valeurs texte, voir *Limites de ressources* |
| `epikodi.library.query({ kind?, text?, limit? })` | `library.read` | 50 éléments max `{ id, title, kind, year }` |
| `epikodi.player.pause()` / `resume()` / `stop()` / `seek(seconds)` | `playback.control` | |
| `epikodi.player.state()` | `playback.events` | `{ status, title, position }`, jamais l'adresse du flux |
| `epikodi.settings.get()` | `settings` | valeurs par défaut du manifest, remplacées par celles de l'utilisateur |

`setTimeout` et `setInterval` fonctionnent (c'est ainsi qu'un plugin se
rafraîchit), dans les limites décrites plus bas. `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`,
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

## Aide de l'éditeur : les types

`plugins/epikodi.d.ts` décrit tout ce qu'un plugin peut appeler
(`epikodi.ui.set`, les composants, les hooks, la permission que demande chaque
appel). Commencez `main.js` par `// @ts-check` : votre éditeur (VS Code,
WebStorm…) vérifie vos appels et les complète. `plugins/jsconfig.json`
s'applique déjà à chaque dossier de plugin.

```js
// @ts-check
/// <reference path="../epikodi.d.ts" />
epikodi.ui.set("lockscreen", { type: "text", text: "x" });   // error: not a slot
epikodi.ui.set("home.main", { type: "icon", name: "skull" }); // error: unknown icon
```

À savoir : un composant construit **à part** perd ses types littéraux
(`type: "button"` devient `string`). Annotez-le :

```js
/** @type {UINode[]} */
const controls = [{ type: "button", label: "Go", action: "go" }];
```

Un test vérifie avec ce fichier les plugins du dépôt qui portent
`// @ts-check`, et que ses listes (slots, icônes, couleurs) correspondent à
l'app : les types ne peuvent pas devenir obsolètes en silence.

## Tutoriel : de zéro à un plugin qui marche

Il faut le dépôt cloné et `just install` lancé (voir le README principal).
Aucun autre outil.

1. **Créez-le** à partir d'un modèle (`widget`, `source`, `metadata` ou `theme`) :

   ```bash
   just plugin-new hello widget
   ```

   Cela crée `plugins/hello/manifest.json` et `main.js`. Le modèle de widget
   dessine une carte avec un bouton, lit un réglage et met à jour un composant
   quand on appuie sur le bouton :

   ```js
   // plugins/hello/main.js (generated, abridged)
   async function draw() {
     const { name } = await epikodi.settings.get();
     await epikodi.ui.set("home.main", {
       type: "stack", card: true, direction: "column", gap: 2,
       children: [
         { type: "text", id: "message", text: `Hello, ${name}!`, size: "lg", bold: true },
         { type: "button", label: "Click me", action: "click", icon: "star" },
       ],
     });
   }
   epikodi.register({
     onAction(action) {
       if (action === "click") return epikodi.ui.update("home.main", "message", { text: "Clicked!" });
     },
     onSettingsChanged: draw,
   });
   draw();
   ```

2. **Modifiez** `manifest.json` : votre `id` (par exemple `fr.myteam.hello`),
   la `description`, et les permissions dont votre code se sert vraiment
   (l'utilisateur les voit, et tout le reste est refusé).
3. **Vérifiez-le** : `just plugins-check` valide le manifest, le code et les
   types, avec les règles que l'app applique au démarrage du plugin.
4. **Empaquetez-le** : `just plugins-pack` écrit `plugins/dist/hello.epkg` (et
   `SHA256SUMS`).
5. **Installez-le** dans l'app : *Installer une extension…* (ou *Parcourir un
   catalogue…* et choisissez `plugins/dist`), puis acceptez les permissions. La
   carte apparaît. Cliquez sur le bouton : seul le texte change. *Réglages*
   change `name` sans redémarrage.
6. **Changez-le et recommencez** : modifiez, `just plugins-pack`, installez le
   nouveau fichier. Seul votre plugin redémarre (augmentez la `version` pour
   voir le déroulement d'une mise à jour).

Les autres modèles : un plugin `source` répond à `search(query)` avec des
contenus lisibles et **sous licence**, un plugin `metadata` répond à
`getMetadata(...)` ou `null`, un `theme` est un manifest avec des couleurs (pas
de code). `plugins/meteo` (icône en haut à gauche + carte + cache hors ligne),
`plugins/horloge` (met à jour un seul nœud) et `plugins/source-archive` sont
des exemples complets.

## Cycle de vie

| Action | Ce qui se passe |
| ------ | --------------- |
| Installer | le zip est vérifié, décompressé dans `<app data>/plugins/<id>`, **pas lancé** |
| Accepter | les permissions et hôtes acceptés sont enregistrés ; le plugin démarre |
| Désactiver | le consentement est retiré et le worker est arrêté |
| Thème | pas de consentement, rien ne tourne : *Utiliser* l'applique, désinstaller le thème actif rétablit celui par défaut |
| Mettre à jour | installer le nouveau `.epkg` ; voir la règle plus haut. Seul ce plugin redémarre |
| Désinstaller | worker arrêté ; dossier, consentement, réglages et données stockées supprimés |

L'app envoie un ping à chaque plugin toutes les 2 s. Un plugin qui manque 3
pings d'affilée (un `while (true) {}` n'importe où dans son code, même quand
personne ne l'appelle) voit son worker arrêté et son interface effacée ; l'app
continue de tourner et affiche un message. Le compte des pings ne dépend pas
de l'horloge : un portable en veille ne tue rien. Activer, désactiver, mettre à
jour ou retirer un plugin ne touche **que ce plugin** : les autres continuent
de tourner, avec leur interface et leur état, sans être rechargés. Un plugin
qui a planté n'est pas relancé par un changement sans rapport ; l'activer de
nouveau, ou installer une nouvelle version, le relance. Un hook qui prend plus de
**10 s** (un réseau lent, par exemple) fait seulement échouer cet appel : le
plugin continue de tourner.

## Publier un plugin

Un plugin se distribue sous forme de fichier `.epkg` (un zip). Le publier,
c'est vérifier qu'il est correct, lui donner une version et mettre le fichier
là où les utilisateurs le trouvent.

**Avant de publier**

1. `just plugins-check` passe (manifest, code, types).
2. Le manifest ne demande **que** les permissions, hôtes et slots dont le code
   se sert. Moins de permissions, c'est un écran de consentement plus court et
   moins de raisons de refuser.
3. Les contenus sont **légaux** : un plugin `source` donne une `license` pour
   chaque résultat et ne renvoie jamais vers des contenus piratés. Respectez
   les conditions des API appelées et citez-les comme elles le demandent
   (`credit` dans un résultat). Ne copiez ni le nom, ni le logo, ni
   l'interface d'un autre produit.
4. `description`, `author` et une vraie `version` sont remplis. Les versions
   suivent le [versionnage sémantique](https://semver.org/lang/fr/) :
   `MAJEURE.MINEURE.CORRECTIF`. `just plugins-pack` refuse le reste.
5. Aucun secret dans le code (une clé d'API dans `main.js` est lisible par
   tous ceux qui installent le plugin).

**Versions et mises à jour**

- L'`id` ne change jamais ; la `version` augmente à chaque publication.
  Installer un `.epkg` avec le même `id` est une mise à jour, et seul ce plugin
  redémarre.
- Mêmes permissions, hôtes et slots : la mise à jour démarre aussitôt. Une
  permission, un hôte ou un slot **nouveau** : le plugin reste arrêté jusqu'à
  ce que l'utilisateur accepte de nouveau. Évitez d'ajouter des permissions
  dans un correctif.
- Mettre à jour un plugin arrêté parce qu'il avait planté lui redonne une chance.

**Où mettre le fichier**

- Joignez `hello.epkg` à une release GitHub (ou à toute page de
  téléchargement) avec la ligne du paquet dans `SHA256SUMS`, pour que les
  utilisateurs puissent le vérifier : `sha256sum hello.epkg`.
- Pour un groupe d'utilisateurs (une école, une famille), mettez les `.epkg`
  dans un dossier partagé : ils le choisissent dans *Parcourir un catalogue…*
  et installent depuis la liste (la version et la description sont affichées,
  un paquet invalide n'est pas proposé).
- Pour livrer un plugin **avec le projet**, mettez son dossier dans `plugins/` :
  il est vérifié et empaqueté avec les autres, et ses tests tournent dans la CI.

**Désinstaller** retire le plugin, son consentement, ses réglages et ses
données stockées.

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

Un plugin est du code non fiable, écrit par n'importe qui. Il tourne dans un
Web Worker (pas de DOM, pas d'IPC Tauri) et ne parle à l'app qu'à travers
`epikodi`. Les couches, de la plus forte à la plus faible :

1. **CSP** (`tauri.conf.json`) : `connect-src` n'a aucun hôte externe (seule
   exception, `http://127.0.0.1:*` pour les
   [serveurs de l'app](../desktop/http-api.md), voir *Limites connues*),
   `script-src 'self'` interdit `eval`, `new Function` et les scripts distants,
   `img-src` n'a aucun hôte distant. Un Worker blob en hérite : même un plugin
   qui trouverait `fetch` ne peut rien envoyer dehors. *C'est de la
   configuration : `security-config.test.ts` échoue si quelqu'un l'assouplit.*
2. **Une seule porte vers le réseau, en Rust** (`plugin_fetch`) : la webview
   n'a **aucune permission HTTP**. Une requête de plugin est vérifiée en Rust
   avec sa propre copie du consentement :
   - l'utilisateur a accordé `network`, et l'adresse est en https ;
   - l'hôte est dans le manifest installé **et** a été accepté ;
   - c'est un nom DNS (pas d'adresse IP, pas de `localhost`, `.local` ni
     `.internal`) ;
   - **chaque adresse obtenue est publique** (votre NAS, votre routeur et
     `localhost` sont refusés : SSRF), et Rust se connecte à l'adresse qu'il a
     vérifiée (pas de seconde résolution : DNS rebinding) ;
   - pas de redirection, 10 s au maximum, et le corps est coupé à la limite de
     taille **pendant le téléchargement** (2 Mo de texte, 300 Ko d'image).
3. **Consentement gardé par Rust** (`sync_grants`) : à chaque rechargement,
   l'app dit à Rust exactement ce qui est accepté, et Rust oublie tout le
   reste. Si Rust ne peut pas l'enregistrer, rien ne démarre.
4. **Broker** (`Plugin.ts`) : chaque requête est vérifiée contre les
   permissions, hôtes et slots acceptés, et contre les limites de ressources
   ci-dessous. Les méthodes inconnues sont refusées, même si un plugin forge le
   message à la main.
5. **Sandbox** (`sandbox.ts`) : les API d'E/S sont retirées du worker **et de
   chaque prototype au-dessus de lui**, les minuteurs sont bornés, et un code
   qui contient `import()` ou `import.meta` est refusé au démarrage du plugin
   (c'est de la syntaxe : impossible à retirer, et cela charge du code distant).
6. **Les réponses sont validées** (`hooks.ts`, `theme.ts`, `ui/nodes.ts`) : un
   résultat de source demande une licence et un flux sur un hôte déclaré, un
   thème doit être lisible, les images doivent être intégrées (pas d'URL
   distante), les composants viennent d'un vocabulaire fixe (pas de HTML, pas
   de CSS).
7. **Installation** (`store.rs`) : le manifest est validé avant toute
   écriture ; seuls `manifest.json`, `main.js` et `icon.png` sont extraits,
   5 Mo max chacun ; pas de chemins `../` ; l'ancienne version n'est remplacée
   qu'une fois la nouvelle entièrement écrite.

### Limites de ressources

| Ressource | Limite | En cas de dépassement |
| --------- | ------ | --------------------- |
| Plugin figé (boucle infinie) | 3 pings manqués, un toutes les 2 s | worker arrêté, utilisateur prévenu |
| Mémoire | 32 Mo | extension arrêtée, utilisateur prévenu |
| Temps processeur | 2 s d'affilée, ou 2,5 s par période de 10 s | extension arrêtée, utilisateur prévenu |
| Requêtes au broker | 100 par seconde | worker arrêté, utilisateur prévenu |
| Mises à jour de l'interface | 30 par seconde | l'appel échoue |
| Requêtes réseau en cours | 6 | l'appel échoue |
| Réponse réseau | 2 Mo de texte, 300 Ko d'image, 10 s | l'appel échoue (coupé pendant le téléchargement) |
| Données stockées | 100 clés, 1 000 000 caractères au total, 100 000 par valeur, 64 par nom de clé | l'écriture échoue |
| Minuteurs | 20 intervalles (250 ms min), 200 timeouts en attente, pas de minuteur sous forme de texte | l'appel échoue |
| Arbre d'interface | 80 composants, profondeur 6, 20 éléments de liste | le surplus est ignoré |
| Paquet | 5 Mo par fichier | installation refusée |

### Mesuré, pas supposé

[`docs/plugins/sandbox-probe/`](./sandbox-probe/README.md) lance environ
vingt-cinq attaques depuis un plugin hostile dans un vrai Worker, avec un
serveur espion qui enregistre chaque requête sortie. C'est un outil manuel,
lancé dans **Chromium** (le moteur de WebView2 sous Windows) et dans
**WebKitGTK 2.52.6** (le moteur de Tauri sous Linux) :

| Configuration | Ce qui a atteint le serveur espion (Chromium comme WebKitGTK) |
| ------------- | ------------------------------------------------------------- |
| sandbox + CSP de Tauri | rien ; `eval`, `new Function` et `import()` sont bloqués dans le Worker : la CSP **s'applique** donc aux Workers blob dans les deux moteurs |
| sandbox seule, sans CSP | `import()` (d'où la vérification de syntaxe au démarrage) |
| première version de la sandbox, sans CSP | `fetch` par `Object.getPrototypeOf(self)`, et `import()` |

La première ligne est celle qui compte : la CSP est la barrière, la sandbox et
le broker sont de la défense en profondeur. L'app entière a aussi été chargée
dans WebKitGTK avec la vraie CSP : les Workers démarrent, les plugins dessinent
dans leurs slots, le seul accès réseau est `plugin_fetch`, les thèmes changent
à chaud et le choix survit à un redémarrage. La porte réseau elle-même
(`fetch.rs`) a été essayée contre de vrais serveurs HTTPS.

### Limites connues

- **La mémoire n'est pas plafonnée.** Un Worker peut être arrêté quand il se
  fige ou inonde l'app, mais un plugin qui alloue lentement (en rendant la main
  entre deux allocations) n'est pas détecté. Une vraie limite demanderait un
  moteur JS embarqué côté Rust (par exemple QuickJS) : voir
  [ADR 0001](../adr/0001-plugin-isolation.md).
- Un plugin qui occupe le processeur tout en rendant souvent la main n'est pas
  détecté non plus.
- **Pas testé sous macOS** (WKWebView, proche de WebKitGTK mais pas
  identique) : lancez-y une fois des attaques comme celles de `run.py`. Windows
  (WebView2) est couvert par l'essai dans Chromium.
- Les mesures ont utilisé un **faux backend Tauri** (les vraies commandes Rust
  ont été testées à part) ; l'auteur de ce document n'a pas lancé l'app
  complète dans la vraie coquille Tauri.
- **La CSP laisse passer `127.0.0.1`**, dont l'interface a besoin pour le
  serveur de médias (port aléatoire). Un plugin qui contournerait la sandbox et
  retrouverait `fetch` pourrait donc joindre les serveurs locaux, et demander au
  serveur de médias de contacter une adresse (`POST /sources`). Pour cette voie,
  la seule barrière est la sandbox. Les mesures ci-dessus datent d'avant
  cette exception.
- Le consentement vit dans `localStorage` (l'interface) et est recopié dans
  Rust. Une compromission de la webview elle-même (pas d'un plugin) pourrait le
  changer.
- La bibliothèque et le lecteur sont des substituts en mémoire (voir
  *Services de bibliothèque et de lecture*).
- Un plugin ne peut pas encore ajouter d'écrans entiers ni d'entrées de menu,
  seulement remplir les slots.
