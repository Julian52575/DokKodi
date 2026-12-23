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
| `epikodi.fetchJson(url)` | `network` | https, allowed host, public addresses only, **no redirects**, 2 MB max (cut while downloading), HTTP errors throw |
| `epikodi.fetchImage(url)` | `network` | same rules, image/png, jpeg, webp or gif (no SVG), 300 KB max; returns a `data:` URI to use in `ui` or in a result |
| `epikodi.storage.get(key)` / `set(key, value)` / `remove(key)` | `storage` | text values, see *Resource limits* |
| `epikodi.library.query({ kind?, text?, limit? })` | `library.read` | max 50 items `{ id, title, kind, year }` |
| `epikodi.player.pause()` / `resume()` / `stop()` / `seek(seconds)` | `playback.control` | |
| `epikodi.player.state()` | `playback.events` | `{ status, title, position }`, never the stream address |
| `epikodi.settings.get()` | `settings` | manifest defaults overridden by the user's values |

`setTimeout` and `setInterval` work (that is how a plugin refreshes itself), with the limits above.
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

## Editor help: types

`plugins/epikodi.d.ts` describes everything a plugin can call (`epikodi.ui.set`, the components, the hooks,
the permissions each call needs). Start `main.js` with `// @ts-check` and your editor (VS Code, WebStorm...)
checks your calls and autocompletes; `plugins/jsconfig.json` already enables it for every plugin folder.

```js
// @ts-check
/// <reference path="../epikodi.d.ts" />
epikodi.ui.set("lockscreen", { type: "text", text: "x" });   // error: not a slot
epikodi.ui.set("home.main", { type: "icon", name: "skull" }); // error: unknown icon
```

One thing to know: a component built **apart** loses its literal types (`type: "button"` becomes `string`).
Annotate it:

```js
/** @type {UINode[]} */
const controls = [{ type: "button", label: "Go", action: "go" }];
```

A test compiles every plugin of this repository against the file, and checks that its lists (slots,
icons, tones) match the app, so the types cannot silently go out of date.

## Tutorial: from zero to a working plugin

You need the repository cloned and `just install` done (see the main README). No other tool.

1. **Create it** from a template (`widget`, `source`, `metadata` or `theme`):

   ```bash
   just plugin-new hello widget
   ```

   This creates `plugins/hello/manifest.json` and `main.js`. The widget template draws a card with a
   button, reads a setting, and updates one component when the button is pressed:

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

2. **Edit** `manifest.json`: your `id` (for example `fr.myteam.hello`), the `description`, and the
   permissions your code really uses (the user sees them, and everything else is refused).
3. **Check it**: `just plugins-check` validates the manifest, the code and the types, with the same
   rules the app applies when it starts the plugin.
4. **Pack it**: `just plugins-pack` writes `plugins/dist/hello.epkg` (and `SHA256SUMS`).
5. **Install it** in the app: *Installer une extension…* (or *Parcourir un catalogue…* and pick
   `plugins/dist`), accept the permissions. The card appears. Click the button: only the text changes.
   *Réglages* changes `name` without a restart.
6. **Change it and try again**: edit, `just plugins-pack`, install the new file. Only your plugin
   restarts (raise the `version` to see the update flow).

The other templates: a `source` plugin answers `search(query)` with playable, **licensed** contents, a
`metadata` plugin answers `getMetadata(...)` or `null`, a `theme` is a manifest with colors (no code).
`plugins/meteo` (icon top-left + card + offline cache), `plugins/horloge` (updates one node) and
`plugins/source-archive` are complete examples.

## Lifecycle

| Action | What happens |
| ------ | ------------ |
| Install | the zip is checked, unzipped into `<app data>/plugins/<id>`, **not run** |
| Accept | the accepted permissions and hosts are saved; the plugin starts |
| Disable | the consent is withdrawn and the worker is terminated |
| Theme | no consent, nothing runs: *Utiliser* applies it, uninstalling the active one restores the default |
| Update | install the new `.epkg`; see the rule above. Only this plugin restarts |
| Uninstall | worker stopped, folder, consent, settings and stored data deleted |

The app pings every plugin every 2 s. A plugin that misses 3 pings in a row (a
`while (true) {}` anywhere in its code, even when nobody called it) gets its worker
terminated and its UI erased; the app keeps running and shows a message. The ping count
does not depend on the clock, so a sleeping laptop kills nothing. Enabling, disabling, updating or removing a plugin touches **only that plugin**: the others keep
running, with their UI and their state, and are never reloaded. A plugin that crashed is not
restarted by an unrelated change; activating it again, or installing a new version, retries it.
A hook that takes more
than **10 s** (a slow network, say) only fails that call: the plugin keeps running.

## Publishing a plugin

A plugin is distributed as its `.epkg` file (a zip). Publishing means: make sure it is correct, give it a
version, and put the file where users can find it.

**Before you publish**

1. `just plugins-check` passes (manifest, code, types).
2. The manifest asks for **only** the permissions, hosts and slots the code uses. Fewer permissions
   means a shorter consent screen and fewer reasons to be refused.
3. Contents are **legal**: a `source` plugin gives a `license` for every result, and never links to
   pirated contents. Respect the terms of the APIs you call and give the attribution they ask for
   (`credit` in a result). Do not copy the name, logo or interface of another product.
4. `description`, `author` and a real `version` are filled in. Versions follow
   [semantic versioning](https://semver.org): `MAJOR.MINOR.PATCH`. `just plugins-pack` refuses anything else.
5. No secret in the code (an API key in `main.js` is readable by anyone who installs the plugin).

**Versions and updates**

- The `id` never changes; the `version` goes up at each release. Installing a `.epkg` with the same
  `id` is an update, and only that plugin restarts.
- Same permissions, hosts and slots: the update starts at once. A **new** permission, host or slot: the
  plugin stays stopped until the user accepts again. Avoid adding permissions in a patch release.
- A change in a plugin that was stopped because it crashed gives it another chance.

**Where to put the file**

- Attach `hello.epkg` to a GitHub Release (or any download page) with the `SHA256SUMS` line of the
  package, so users can check it: `sha256sum hello.epkg`.
- For a group of users (a school, a family), put the `.epkg` files in a shared folder: they choose it in
  *Parcourir un catalogue…* and install from the list (version and description are shown, an invalid
  package is not offered).
- To ship a plugin **with the project**, put its folder in `plugins/`: it is checked and packed with the
  others, and its tests run in the CI.

**Uninstalling** removes the plugin, its consent, its settings and its stored data.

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

What a plugin is: untrusted code written by anyone. It runs in a Web Worker (no DOM, no Tauri
IPC) and can only talk to the app through `epikodi`. The layers, from the strongest:

1. **CSP** (`tauri.conf.json`): `connect-src` has no external host, `script-src 'self'` forbids
   `eval`, `new Function` and remote scripts, `img-src` has no remote host. A blob Worker inherits it,
   so even a plugin that found `fetch` cannot send data out. *This is configuration, so
   `security-config.test.ts` fails if someone loosens it.*
2. **One network door, in Rust** (`plugin_fetch`): the webview has **no HTTP permission at all**.
   A plugin request is checked in Rust with its own copy of the consent: the user granted
   `network`; https only; the host is in the installed manifest **and** was accepted; it is a DNS
   name (no IP address, no `localhost`, `.local`, `.internal`); **every address it resolves to is
   public** (your NAS, router, `localhost` are refused: SSRF) and Rust connects to the address it
   checked (no second lookup: DNS rebinding); no redirect; 10 s; the body is cut at the size
   limit **while downloading** (2 MB text, 300 KB image).
3. **Consent kept by Rust** (`sync_grants`): at every reload the app tells Rust exactly what is
   accepted now, and Rust forgets everything else. If Rust cannot record it, nothing starts.
4. **Broker** (`Plugin.ts`): every request is checked against the accepted permissions, hosts and
   slots, and against the resource limits below. Unknown methods are refused, even if a plugin
   forges the message by hand.
5. **Sandbox** (`sandbox.ts`): the I/O APIs are removed from the worker **and from every prototype
   above it**, timers are bounded, and code containing `import()` or `import.meta` is refused when
   the plugin starts (it is syntax, it cannot be removed, and it loads remote code).
6. **Answers are validated** (`hooks.ts`, `theme.ts`, `ui/nodes.ts`): a source result needs a license
   and a stream on a declared host, a theme must be readable, images must be embedded (no remote
   URL), components come from a fixed vocabulary (no HTML, no CSS).
7. **Install** (`store.rs`): the manifest is validated before anything is written; only
   `manifest.json`, `main.js` and `icon.png` are extracted, each capped at 5 MB; no `../` paths; the
   old version is replaced only once the new one is fully written.

### Resource limits

| Resource | Limit | When exceeded |
| -------- | ----- | ------------- |
| Frozen plugin (infinite loop) | 3 missed pings of 2 s | worker terminated, user told |
| Requests to the broker | 100 per second | worker terminated, user told |
| UI updates | 30 per second | the call fails |
| Requests in flight on the network | 6 | the call fails |
| Network answer | 2 MB text, 300 KB image, 10 s | the call fails (cut while downloading) |
| Stored data | 100 keys, 1 000 000 characters in total, 100 000 per value, 64 per key name | the write fails |
| Timers | 20 intervals (min 250 ms), 200 pending timeouts, no string timers | the call fails |
| UI tree | 80 components, depth 6, 20 list items | the extra is dropped |
| Package | 5 MB per file | install refused |

### Measured, not assumed

`docs/plugins/sandbox-probe/` runs about twenty-five attacks from a hostile plugin inside a real Worker,
with a spy server that records every request that gets out. It is a manual tool (see its README), run in
**Chromium** (the engine of WebView2 on Windows) and in **WebKitGTK 2.52.6** (the engine of Tauri on Linux):

| Configuration | What reached the spy server (Chromium and WebKitGTK alike) |
| ------------- | ---------------------------------------------------------- |
| sandbox + Tauri CSP | nothing; `eval`, `new Function` and `import()` are blocked inside the Worker, so the CSP **does** apply to blob Workers in both engines |
| sandbox only, no CSP | `import()` (hence the syntax check at start-up) |
| first version of the sandbox, no CSP | `fetch` through `Object.getPrototypeOf(self)`, and `import()` |

The first line is what matters: the CSP is the barrier, the sandbox and the broker are defence in depth.
The whole app was also loaded in WebKitGTK with the real CSP: Workers start, plugins draw in their slots,
the only network access is `plugin_fetch`, themes switch at runtime and the choice survives a restart.
The network door itself (`fetch.rs`) was run against real HTTPS servers.

### Known limits

- **Memory is not capped.** A Worker can be stopped when it freezes or floods, but a plugin that
  allocates memory slowly (yielding between allocations) is not detected. A hard limit needs an
  embedded JS engine on the Rust side (for example QuickJS): see `docs/adr/0001-plugin-isolation.md`.
- A plugin that keeps the CPU busy while yielding often (not blocking) is not detected either.
- **Not tested on macOS** (WKWebView, close to WebKitGTK but not identical): if the sujet's second
  system is macOS, run `run.py`-style attacks there once. Windows (WebView2) is covered by the Chromium run.
- What was measured used a **fake Tauri backend** (the real Rust commands were tested separately);
  the full app in the real Tauri shell has not been run by the author of this document.
- The consent lives in `localStorage` (the UI) and is mirrored to Rust. A compromise of the webview
  itself (not of a plugin) could change it.
- The library and the player are in-memory placeholders (see *Library and player services*).
- A plugin cannot add whole screens or menu entries yet, only fill the slots.
