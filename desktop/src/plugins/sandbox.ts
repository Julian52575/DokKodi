// Source of the bootstrap that runs inside the Worker, before the plugin's own code.
// It exposes `epikodi` (the plugin's only door to the outside) and removes direct I/O.
// The real security is the broker in Plugin.ts and the CSP; this just closes the easy exits.
//
// Everything is wrapped in a function: the plugin code is appended to the same script, so
// without it a plugin declaring `let n` (or reading `wait`/`ask`) would clash with our internals.
export const BOOTSTRAP = `
(() => {
  let hooks = {}, n = 0; const wait = {};
  const ask = (method, params) => new Promise((ok, ko) => {
    const id = ++n; wait[id] = { ok, ko }; postMessage({ type: "req", id, method, params });
  });
  const epikodi = Object.freeze({
    register: (h) => { hooks = h; },
    fetchJson: async (url) => JSON.parse(await ask("fetch", { url })),
    fetchImage: (url) => ask("image", { url }), // -> "data:image/...;base64,..." to use in ui or in a result
    settings: Object.freeze({ get: () => ask("settings.get", {}) }),
    storage: Object.freeze({ get: (key) => ask("storage.get", { key }), set: (key, value) => ask("storage.set", { key, value }) }),
    library: Object.freeze({ query: (q) => ask("library.query", q || {}) }),
    player: Object.freeze({
      pause: () => ask("player.pause", {}), resume: () => ask("player.resume", {}), stop: () => ask("player.stop", {}),
      seek: (seconds) => ask("player.seek", { seconds }), state: () => ask("player.state", {}),
    }),
    ui: Object.freeze({
      set: (slot, tree) => ask("ui.set", { slot, tree }),
      update: (slot, id, patch) => ask("ui.update", { slot, id, patch }),
      remove: (slot) => ask("ui.remove", { slot }),
    }),
  });
  Object.defineProperty(self, "epikodi", { value: epikodi, writable: false, configurable: false });

  self.onmessage = async ({ data: m }) => {
    if (m.type === "ping") postMessage({ type: "pong" }); // a frozen plugin cannot answer: the app kills it
    if (m.type === "res") { const w = wait[m.id]; delete wait[m.id]; if (w) m.error ? w.ko(new Error(m.error)) : w.ok(m.result); }
    if (m.type === "hook") {
      try { postMessage({ type: "ret", id: m.id, result: await hooks[m.name]?.(...m.args) }); }
      catch (e) { postMessage({ type: "ret", id: m.id, error: (e && e.message) || String(e) }); }
    }
  };

  for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts",
                   "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker"]) {
    try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }); } catch {}
  }
})();
`;
