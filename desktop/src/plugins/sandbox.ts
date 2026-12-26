// Source of the bootstrap that runs inside the Worker, before the plugin's own code.
// It exposes `epikodi` (the plugin's only door to the outside) and removes direct I/O.
// Layers: the CSP (connect-src has no external host) is the barrier for the network, the broker in
// Plugin.ts and the Rust commands check every permission; this closes the easy exits.
// Measured in a real browser: with a CSP nothing leaks; without one only `import()` still could,
// which is why `findForbiddenSyntax` (below) refuses plugin code that contains it.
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
    storage: Object.freeze({
      get: (key) => ask("storage.get", { key }), set: (key, value) => ask("storage.set", { key, value }),
      remove: (key) => ask("storage.remove", { key }),
    }),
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

  // Timers: bounded in number and speed (best effort; the heartbeat in Plugin.ts is the real guard).
  const MAX_TIMEOUTS = 200, MAX_INTERVALS = 20, MIN_INTERVAL_MS = 250;
  const realSetTimeout = self.setTimeout.bind(self), realSetInterval = self.setInterval.bind(self);
  const realClearTimeout = self.clearTimeout.bind(self), realClearInterval = self.clearInterval.bind(self);
  const timeouts = new Set(), intervals = new Set();
  const fn = (f) => { if (typeof f !== "function") throw new TypeError("a timer needs a function"); return f; };
  const timers = {
    setTimeout: (f, ms, ...a) => {
      fn(f); if (timeouts.size >= MAX_TIMEOUTS) throw new Error("too many timers");
      const id = realSetTimeout((...x) => { timeouts.delete(id); f(...x); }, ms, ...a);
      timeouts.add(id); return id;
    },
    setInterval: (f, ms, ...a) => {
      fn(f); if (intervals.size >= MAX_INTERVALS) throw new Error("too many intervals");
      const id = realSetInterval(f, Math.max(MIN_INTERVAL_MS, Number(ms) || 0), ...a);
      intervals.add(id); return id;
    },
    clearTimeout: (id) => { timeouts.delete(id); realClearTimeout(id); },
    clearInterval: (id) => { intervals.delete(id); realClearInterval(id); },
  };
  for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const k of Object.keys(timers)) {
      if (o === self || Object.prototype.hasOwnProperty.call(o, k)) {
        try { Object.defineProperty(o, k, { value: timers[k], writable: false, configurable: false }); } catch {}
      }
    }
  }

  // Remove the I/O APIs on the global object AND on every prototype above it:
  // Object.getPrototypeOf(self).fetch still worked when only self was cleaned.
  const BLOCKED = ["fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts",
                   "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker", "RTCPeerConnection"];
  for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const k of BLOCKED) {
      if (o === self || Object.prototype.hasOwnProperty.call(o, k)) {
        try { Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false }); } catch {}
      }
    }
  }
})();
`;

/**
 * `import(url)` is syntax: it cannot be removed from the Worker, and it loads remote code without
 * any API call. `eval` and `new Function` are blocked by the CSP, so a literal in the source is the
 * only way to write it: refuse such code at load time.
 */
export function findForbiddenSyntax(code: string): string | null {
  const m = /\bimport\s*(\(|\.meta)/.exec(code);
  return m ? "import() est interdit dans une extension" : null;
}
