// What a plugin expects from a Web Worker and QuickJS does not have. Runs before the bootstrap.
var self = globalThis;
(() => {
  const post = globalThis.__post;
  delete globalThis.__post;
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  const hidden = (name, value) => Object.defineProperty(globalThis, name, { value });

  define("postMessage", (message) => post(JSON.stringify(message)));
  define("console", { log() {}, info() {}, warn() {}, error() {}, debug() {} });
  hidden("__deliver", (json) => void globalThis.onmessage?.({ data: JSON.parse(json) }));

  // Timers: the host asks when the next one is due and calls __runDue then.
  const timers = new Map();
  let last = 0;
  const add = (fn, ms, args, repeat) => {
    const delay = Math.max(repeat ? 1 : 0, Number(ms) || 0);
    timers.set(++last, { fn, args, at: Date.now() + delay, every: repeat ? delay : 0 });
    return last;
  };
  define("setTimeout", (fn, ms, ...args) => add(fn, ms, args, false));
  define("setInterval", (fn, ms, ...args) => add(fn, ms, args, true));
  define("clearTimeout", (id) => void timers.delete(id));
  define("clearInterval", (id) => void timers.delete(id));
  hidden("__nextDelay", () => {
    if (timers.size === 0) return -1;
    return Math.max(0, Math.min(...[...timers.values()].map((t) => t.at)) - Date.now());
  });
  hidden("__runDue", () => {
    const now = Date.now();
    for (const [id, t] of [...timers]) {
      if (t.at > now || !timers.has(id)) continue;
      if (t.every) t.at = now + t.every;
      else timers.delete(id);
      t.fn(...t.args);
    }
  });

  const encode = (s) => encodeURIComponent(s).replace(/%20/g, "+");
  define(
    "URLSearchParams",
    class {
      #pairs;
      constructor(init = {}) {
        this.#pairs = Object.entries(init).map(([k, v]) => [k, String(v)]);
      }
      append(k, v) {
        this.#pairs.push([String(k), String(v)]);
      }
      get(k) {
        return this.#pairs.find(([name]) => name === k)?.[1] ?? null;
      }
      toString() {
        return this.#pairs.map(([k, v]) => `${encode(k)}=${encode(v)}`).join("&");
      }
    },
  );

  // No Intl in QuickJS: the time is written the French way.
  const two = (n) => String(n).padStart(2, "0");
  Date.prototype.toLocaleTimeString = function (_locale, options) {
    const time = `${two(this.getHours())}:${two(this.getMinutes())}`;
    return options && !options.second ? time : `${time}:${two(this.getSeconds())}`;
  };
})();
