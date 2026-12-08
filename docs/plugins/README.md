# Plugins

A plugin is a small JavaScript package that adds a feature to DokKodi without
touching its code. Each plugin runs in its **own Web Worker** and can only act
through the `epikodi` object, which asks the app (the *broker*) for everything.
The broker checks the permissions the user accepted, and refuses the rest.

A plugin also **owns its UI**: the app exposes named places (*slots*), and the
plugin tells it *what to draw there* (and later *what to change*). The app
validates that description and draws it with its own components, so the theme
and accessibility stay consistent. A plugin never sends HTML.

```
 plugin main.js ──epikodi.fetchJson()──▶ Worker ──postMessage──▶ broker (Plugin.ts)
                                                                   │ permission? host allowed?
                                              Rust plugin-http ◀───┘
```

Code: `desktop/src/plugins/` (React/TS) and `desktop/src-tauri/src/plugins/` (Rust).

## Package layout

An `.epkg` is a zip with these files **at its root**:

| File | Required | Notes |
| ---- | -------- | ----- |
| `manifest.json` | yes | see below |
| `main.js` | yes, except for themes | one file, classic script (no `import`) |
| `icon.png` | no | reserved |

Any other file in the zip is ignored. Each file is limited to 5 MB.

## `manifest.json`

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | text | unique, `a-z 0-9 . -`, max 64 chars, e.g. `fr.myteam.weather` |
| `name`, `version`, `author`, `description` | text | shown to the user |
| `type` | `widget` \| `source` \| `metadata` \| `theme` | see *Plugin types* |
| `permissions` | list | any of `network`, `storage`, `settings`, `ui`, `library.read`, `playback.control`, `playback.events`; may be empty |
| `slots` | list | where the plugin may draw (see below). Required with `ui`, forbidden without it |
| `network.hosts` | list of hostnames | required to use `network`; exact match, https only |
| `theme` | object | only (and required) for `type: "theme"`, see *Themes* |
| `settings` | list | `{ key, label, type: "text"\|"number"\|"boolean", default }` |

## Permissions

The user sees them at install time and accepts or refuses. Everything else is denied.

| Permission | Gives access to |
| ---------- | --------------- |
| `network` | `epikodi.fetchJson`, only for the hosts listed in `network.hosts` |
| `storage` | `epikodi.storage.get/set`, private to the plugin |
| `settings` | `epikodi.settings.get()` |
| `ui` | `epikodi.ui.*`, only in the slots listed in `slots` |
| `library.read` | `epikodi.library.query()`: titles, kinds and years of the user's library (never file locations) |
| `playback.control` | `epikodi.player.pause/resume/stop/seek()` |
| `playback.events` | the `onPlaybackEvent` hook and `epikodi.player.state()` |

An **update** that asks for a new permission, host or slot is not started until
the user accepts again. An update with the same permissions starts directly.

## Plugin types

| Type | The app calls | Answer (validated by the app) |
| ---- | ------------- | ------------------------------ |
| `widget` | nothing: it draws with `epikodi.ui` | |
| `source` | `search(query)` | list of `{ id, title, year?, streamUrl, license, poster?, credit? }`. **`license` is mandatory** (legal contents only); `streamUrl` must be https on a host of `network.hosts`; `poster` must be an embedded image (use `epikodi.fetchImage`). Max 20 results. |
| `metadata` | `getMetadata({ title, year?, kind })` | `{ title, overview?, poster?, cast[], genres[], rating?, runtime?, credit? }` or `null`. Providers are asked in order, the first useful answer wins. |
| `theme` | nothing: it is data only | see *Themes* |

Any plugin can also implement `onPlaybackEvent(event)` (with `playback.events`),
`onAction(action, value)` and `onSettingsChanged()`. A `source` or `metadata`
plugin usually only needs `network`. If a source is down, the app says so and
still shows the results of the others.

The app side lives in `loader.ts` (`searchSources`, `resolveMetadata`,
`emitPlaybackEvent`) and is used by `SourcesPanel.tsx`.

## Slots

| Slot | Where |
| ---- | ----- |
| `header.left`, `header.right` | the top bar, left and right of the title |
| `home.top`, `home.main`, `home.bottom` | the home screen (`home.main` is a 2-column grid) |
| `footer` | the bottom of the page |

To add a slot: add it to `SLOTS` in `desktop/src/plugins/types.ts` and put a
`<Slot name="..." />` in the layout (`App.tsx`). Nothing else changes.

## Drawing: `epikodi.ui`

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

You can call these at load time and whenever you want (a timer, a network answer,
a button). When your plugin stops, crashes or is disabled, what it drew disappears.
At most 30 calls per second.

### Components

| `type` | Props (all optional unless marked) |
| ------ | ---------------------------------- |
| `stack` | `direction` `"row"\|"column"`, `gap` 0-6, `align` `start\|center\|end`, `justify` `start\|center\|end\|between`, `wrap`, `card` (bordered box), `children` |
| `text` | **`text`**, `size` `sm\|md\|lg\|xl`, `tone`, `bold` |
| `icon` | **`name`** (see list), `size`, `tone`, `label` |
| `image` | **`src`** (an embedded `data:image/png\|jpeg\|webp\|gif\|svg+xml;base64,...`), `alt`, `width` (8-256) |
| `button` | **`label`**, **`action`**, `value`, `icon` |
| `list` | `columns` 1-4, `label`, **`items`**: up to 20 of `{ title, subtitle?, image?, action, value? }`. Arrow keys move between items (one tab stop), Enter activates |
| `input` | **`id`**, **`label`**, **`action`**, `placeholder`, `value`. Enter sends the text to `onAction(action, text)` |
| `progress` | **`value`** 0 to 1, **`label`** |

Every component also accepts `id` (to target it with `ui.update`) and `label`
(its accessible name). `tone` is one of `default muted primary success warning danger`:
colors come from the app theme, there is no free CSS.

Icons: `sun cloud-sun cloud cloud-rain cloud-drizzle cloud-snow cloud-lightning cloud-fog moon wind
thermometer droplets clock timer calendar music film tv play pause star heart bell wifi wifi-off
volume info warning check x refresh settings`.

Accessibility: an `icon` without `label` is decoration and hidden from screen readers;
give a `label` when it carries information (an icon must never be the only way to
know something). Give every `image` an `alt`. Buttons are real buttons, focusable with the keyboard.

Anything that does not fit (unknown type, bad value, remote image, too deep, more than
80 components, texts cut at 300 characters) is **dropped**, not displayed. A `ui.update`
with an invalid patch is **refused** (an error), the node is not removed.

## Hooks and other API

Register hooks once, at load time:

```js
epikodi.register({
  onAction(action, value) { /* a button, list item or input with this `action` was used */ },
  onSettingsChanged() { /* the user saved new settings: redraw */ },
  onPlaybackEvent(e) { /* { kind: "play"|"pause"|"resume"|"stop"|"ended"|"seek", title?, position } */ },
  // source plugins:   search(query)
  // metadata plugins: getMetadata({ title, year, kind })
});
```

| API (called by the plugin) | Needs | Notes |
| -------------------------- | ----- | ----- |
| `epikodi.fetchJson(url)` | `network` | https, allowed host, **no redirects**, 2 MB max (refused before download when the server announces more), HTTP errors throw |
| `epikodi.fetchImage(url)` | `network` | same rules, image/png, jpeg, webp or gif, 300 KB max; returns a `data:` URI to use in `ui` or in a result |
| `epikodi.storage.get(key)` / `set(key, value)` | `storage` | text values, 100 000 chars max |
| `epikodi.library.query({ kind?, text?, limit? })` | `library.read` | max 50 items `{ id, title, kind, year }` |
| `epikodi.player.pause()` / `resume()` / `stop()` / `seek(seconds)` | `playback.control` | |
| `epikodi.player.state()` | `playback.events` | `{ status, title, position }`, never the stream address |
| `epikodi.settings.get()` | `settings` | manifest defaults overridden by the user's values |

`setTimeout` and `setInterval` work (that is how a plugin refreshes itself).
`fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`, `indexedDB` and the
other direct I/O APIs do not exist inside the worker. Your code runs in its own
scope: you can name your variables as you like.

## Themes

A theme is a package with **only a manifest** (no `main.js`, no permission, no slot, no network):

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

- `font`: `sans`, `serif`, `mono` or `rounded` (system fonts, nothing is downloaded).
- `scale`: text size multiplier, 0.9 to 1.6.
- `homeLayout`: `grid` (2 columns), `list` (1) or `wide` (3).
- `colors`: all nine, `#rgb` or `#rrggbb` only.
- **Readability is checked at install time** (WCAG 2.2 AA): text over its background needs 4.5:1,
  buttons and accents 3:1. A theme below that is refused with the measured ratio.

The user switches theme in *Thèmes*; it applies immediately (CSS variables) and is remembered.
Two themes ship in `plugins/`: `theme-salon-sombre` and `theme-clair-contraste`.

## Library and player services

`library.read`, `playback.*` and `onPlaybackEvent` go through two interfaces in
`desktop/src/plugins/services.ts` (`LibraryService`, `PlayerService`). Today they have an
**in-memory implementation** that keeps the state and sends the events but plays nothing.
When the real library and the real player (libmpv…) exist, implement the same two interfaces and
call `setServices({ library, player })`: no plugin changes. Contract to respect: update the state
**before** emitting the event.

## Local catalog

*Parcourir un catalogue…* lets the user pick a folder of `.epkg` files (for example
`plugins/dist/`). The app lists them (name, version, type, description; invalid packages are
not offered) and installs the chosen one, with the same permission step as a file install.

## Tutorial: your first plugin

1. Create `plugins/hello/manifest.json`:

   ```json
   {
     "id": "fr.myteam.hello", "name": "Hello", "version": "1.0.0", "author": "Me",
     "description": "Says hello on the home screen.", "type": "widget",
     "main": "main.js", "permissions": ["settings", "ui"], "slots": ["home.main"],
     "settings": [{ "key": "name", "label": "Name", "type": "text", "default": "world" }]
   }
   ```

2. Create `plugins/hello/main.js`:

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

3. `just plugins-pack` builds `plugins/dist/hello.epkg`.
4. In the app: **Installer une extension…**, pick the file, accept the permissions.
   The card appears. Click the button: only the text changes. Use **Réglages** to change
   `name`: no restart needed.

See `plugins/meteo` (icon top-left + card + offline cache) and `plugins/horloge`
(a clock that updates one node) for complete examples.

## Lifecycle

| Action | What happens |
| ------ | ------------ |
| Install | the zip is checked, unzipped into `<app data>/plugins/<id>`, **not run** |
| Accept | the accepted permissions and hosts are saved; the plugin starts |
| Disable | the consent is withdrawn and the worker is terminated |
| Theme | no consent, nothing runs: *Utiliser* applies it, uninstalling the active one restores the default |
<<<<<<< HEAD
| Update | install the new `.epkg`; see the rule above. Only this plugin restarts |
=======
| Update | install the new `.epkg`; see the rule above |
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
| Uninstall | worker stopped, folder, consent, settings and stored data deleted |

The app pings every plugin every 2 s. A plugin that misses 3 pings in a row (a
`while (true) {}` anywhere in its code, even when nobody called it) gets its worker
terminated and its UI erased; the app keeps running and shows a message. The ping count
<<<<<<< HEAD
does not depend on the clock, so a sleeping laptop kills nothing. Enabling, disabling, updating or removing a plugin touches **only that plugin**: the others keep
running, with their UI and their state, and are never reloaded. A plugin that crashed is not
restarted by an unrelated change; activating it again, or installing a new version, retries it.
A hook that takes more
=======
does not depend on the clock, so a sleeping laptop kills nothing. A hook that takes more
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
than **10 s** (a slow network, say) only fails that call: the plugin keeps running.

## Plugins shipped in `plugins/`

| Folder | Type | What it shows |
| ------ | ---- | ------------- |
| `source-archive` | source | films under a Creative Commons or public domain license, from archive.org |
| `metadata-wikipedia` | metadata | summary and poster from Wikipedia (no API key) |
| `veille` | widget (service) | sleep timer: reads the playback events, pauses the player |
| `meteo`, `horloge` | widget | icon + card, and a minimal clock |
| `theme-salon-sombre`, `theme-clair-contraste` | theme | two complete, swappable looks |

The calls to archive.org and Wikipedia are covered by tests with recorded-style fixtures; they
were **not run against the live services** from the development environment, so check them once by hand.

## Try the safety net

`just plugins-pack` also builds plugins that misbehave on purpose:

- `test-evil-loop`: freezes forever at load. Expect a "ne répond plus (gelée)" message after ~8 s.
- `test-evil-net`: calls a host it did not declare. Expect "Refused as expected".
- `test-evil-ui`: draws outside its slot, injects HTML, loads a remote image. Expect one card with 3
  plain-text lines, nothing in the header, no image.

## Security model

Defence in depth, from the strongest:

1. **Rust**: the package is validated before anything is written (manifest first,
   only `manifest.json`/`main.js`/`icon.png`, size caps, no `../` paths); the old
   version is replaced only after the new one is fully written.
2. **Broker** (`Plugin.ts`): every request is checked against the accepted
   permissions and the manifest hosts. Unknown methods are refused, even if a
   plugin forges the message.
3. **CSP** (`tauri.conf.json`): `connect-src` has no external host, and a blob
   worker inherits it, so a plugin that found a `fetch` would still be blocked.
4. **Sandbox** (`sandbox.ts`): the direct I/O APIs are removed from the worker.
5. **Answers are validated** (`hooks.ts`, `theme.ts`, `ui/nodes.ts`): a source result needs a license and a stream on a
   declared host, a theme must be readable, images must be embedded (no remote URL).
6. **UI validation** (`ui/nodes.ts`): a plugin's components are checked against a
   fixed vocabulary (no HTML, no CSS, no remote images, size and depth limits) before
   React draws them. A plugin can only draw in the slots it declared and the user accepted.

Known limits, to keep in mind:

- A Worker can be stopped on a timeout but its **memory** is not capped. A hard
  limit would need an embedded JS engine on the Rust side (for example QuickJS).
- The broker and the consent (`localStorage`) live in the webview, next to the UI.
  The network call itself goes through Rust, but the host check is done in JS.
- `capabilities/default.json` lets the webview call any `https://*` through
  `plugin-http`; only the broker narrows it down per plugin.
- The library and the player are in-memory placeholders (see *Library and player services*).
- A plugin cannot add whole screens or menu entries yet, only fill the slots.
