import { invoke } from "@tauri-apps/api/core";
import { BOOTSTRAP } from "./sandbox";
import { getServices, type MediaKind } from "./services";
import { loadSettings } from "./settings";
import { isSlot, type Manifest, type Permission } from "./types";
import { uiStore } from "./ui/uiStore";

// Which permission each plugin request needs. Unknown methods are refused.
const NEED: Record<string, Permission> = {
  fetch: "network",
  "storage.get": "storage",
  "storage.set": "storage",
  "storage.remove": "storage",
  "settings.get": "settings",
  "ui.set": "ui",
  "ui.update": "ui",
  "ui.remove": "ui",
  image: "network",
  "library.query": "library.read",
  "player.pause": "playback.control",
  "player.resume": "playback.control",
  "player.stop": "playback.control",
  "player.seek": "playback.control",
  "player.state": "playback.events",
};
const KINDS: MediaKind[] = ["movie", "episode", "track", "podcast"];

// Resource limits (a plugin that exceeds them is refused, or stopped when it floods).
const MAX_REQUESTS_PER_SECOND = 100; // all requests together: beyond this the plugin is stopped
const MAX_NETWORK_IN_FLIGHT = 6;
const MAX_STORAGE_KEYS = 100;
const MAX_STORAGE_KEY_CHARS = 64;
const MAX_STORAGE_TOTAL_CHARS = 1_000_000;

export const HOOK_TIMEOUT_MS = 10_000;
export const PING_EVERY_MS = 2_000;
const MAX_MISSED_PINGS = 3;
export const DEAD_AFTER_MS = PING_EVERY_MS * MAX_MISSED_PINGS;
const MAX_UI_CALLS_PER_SECOND = 30;
const MAX_RESPONSE_CHARS = 2_000_000; // also enforced while downloading, in Rust
const MAX_STORED_CHARS = 100_000; // one value

type Params = Record<string, unknown>;
type Pending = { ok: (v: unknown) => void; ko: (e: Error) => void; timer: number };
type FromWorker =
  | { type: "pong" }
  | { type: "ret"; id: number; result?: unknown; error?: string }
  | { type: "req"; id: number; method: string; params?: Params };

/** One plugin = one Worker. Everything the plugin does goes through `broker`. */
export class Plugin {
  private readonly worker: Worker;
  private readonly url: string;
  private n = 0;
  private readonly pending = new Map<number, Pending>();
  private dead = false;
  private awaitingPong = false;
  private missedPings = 0;
  private readonly watchdog: number;
  private uiWindow = { start: 0, calls: 0 };
  private requestWindow = { start: 0, calls: 0 };
  private networkInFlight = 0;

  constructor(
    public manifest: Manifest,
    code: string,
    private readonly granted: Permission[],
    private readonly onCrash: (id: string, why: string) => void,
  ) {
    this.url = URL.createObjectURL(new Blob([BOOTSTRAP, "\n", code], { type: "text/javascript" }));
    try {
      this.worker = new Worker(this.url);
    } catch (e) {
      URL.revokeObjectURL(this.url);
      throw e;
    }
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => void this.onMessage(e.data);
    this.worker.onerror = () => this.crash("erreur dans l'extension");

    // Heartbeat: a plugin stuck in a loop cannot answer, even when nobody is calling it.
    // It counts unanswered pings, not clock time, so a sleeping laptop or a clock change kills nobody.
    this.watchdog = window.setInterval(() => {
      if (this.awaitingPong && ++this.missedPings >= MAX_MISSED_PINGS) return this.crash("ne répond plus (gelée)");
      this.awaitingPong = true;
      this.worker.postMessage({ type: "ping" });
    }, PING_EVERY_MS);
  }

  /** The app calls a hook of the plugin. No answer in time => the call fails. A plugin that is truly
   * frozen is killed by the heartbeat; a slow network must not kill a plugin. */
  hook<T = unknown>(name: string, ...args: unknown[]): Promise<T> {
    return new Promise<T>((ok, ko) => {
      if (this.dead) return ko(new Error("extension arrêtée"));
      const id = ++this.n;
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        ko(new Error(`délai dépassé (${name})`));
      }, HOOK_TIMEOUT_MS);
      this.pending.set(id, { ok: ok as (v: unknown) => void, ko, timer });
      this.worker.postMessage({ type: "hook", id, name, args });
    });
  }

  /** Voluntary stop (disable, reload): the user is not warned. */
  stop(why = "arrêtée") {
    if (this.dead) return;
    this.dead = true;
    clearInterval(this.watchdog);
    this.worker.terminate();
    uiStore.clear(this.manifest.id); // what the plugin drew disappears with it
    URL.revokeObjectURL(this.url);
    this.pending.forEach((p) => {
      clearTimeout(p.timer);
      p.ko(new Error(why));
    });
    this.pending.clear();
  }

  /** Involuntary stop: tell the app, and so the user. */
  private crash(why: string) {
    if (this.dead) return;
    this.stop(why);
    this.onCrash(this.manifest.id, why);
  }

  private async onMessage(m: FromWorker) {
    if (this.dead) return;
    if (m.type === "pong") {
      this.awaitingPong = false;
      this.missedPings = 0;
    } else if (m.type === "ret") {
      this.settle(m);
    } else if (m.type === "req") {
      await this.answer(m);
    }
  }

  /** The plugin's answer to a hook the app called. */
  private settle({ id, result, error }: Extract<FromWorker, { type: "ret" }>) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    if (error) p.ko(new Error(error));
    else p.ok(result);
  }

  /** A request of the plugin: run it through the broker and send the outcome back. */
  private async answer({ id, method, params }: Extract<FromWorker, { type: "req" }>) {
    const now = Date.now();
    if (now - this.requestWindow.start > 1000) this.requestWindow = { start: now, calls: 0 };
    if (++this.requestWindow.calls > MAX_REQUESTS_PER_SECOND) {
      return this.crash(`trop de requêtes (plus de ${MAX_REQUESTS_PER_SECOND} par seconde)`);
    }
    try {
      const result = await this.broker(method, params ?? {});
      if (!this.dead) this.worker.postMessage({ type: "res", id, result });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      if (!this.dead) this.worker.postMessage({ type: "res", id, error });
    }
  }

  // ───────── THE BROKER: every request from the plugin ends up here ─────────
  private async broker(method: string, p: Params): Promise<unknown> {
    const need = NEED[method];
    if (!need) throw new Error(`méthode inconnue : ${method}`);
    if (!this.granted.includes(need)) throw new Error(`permission refusée : ${need}`);
    const ns = `plugin:${this.manifest.id}:`;

    switch (method) {
      case "fetch": {
        const body = await this.get(p.url, "text");
        if (body.length > MAX_RESPONSE_CHARS) throw new Error("réponse trop volumineuse");
        return body;
      }
      case "image": {
        const uri = await this.get(p.url, "image");
        if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(uri)) throw new Error("ce n'est pas une image acceptée");
        return uri;
      }
      case "storage.get":
        return localStorage.getItem(`${ns}data:${String(p.key)}`);
      case "storage.set":
        this.store(`${ns}data:`, String(p.key), String(p.value).slice(0, MAX_STORED_CHARS));
        return true;
      case "storage.remove":
        localStorage.removeItem(`${ns}data:${String(p.key)}`);
        return true;
      case "settings.get":
        return loadSettings(this.manifest);
      case "library.query":
        return this.library(p);
      case "player.pause":
        getServices().player.pause();
        return undefined;
      case "player.resume":
        getServices().player.resume();
        return undefined;
      case "player.stop":
        getServices().player.stop();
        return undefined;
      case "player.seek": {
        const s = Number(p.seconds);
        if (!Number.isFinite(s) || s < 0) throw new Error("position invalide");
        getServices().player.seek(s);
        return undefined;
      }
      case "player.state": {
        const { status, title, position } = getServices().player.state();
        return { status, title, position }; // never the stream url
      }
      default:
        return this.ui(method, p); // ui.set / ui.update / ui.remove
    }
  }

  /**
   * The only network door. Checked here to fail fast, then AGAIN in Rust (`plugin_fetch`), which
   * keeps its own copy of the consent and does the real request: https, host from the manifest,
   * public addresses only, no redirect, size and time limits.
   */
  private async get(rawUrl: unknown, kind: "text" | "image"): Promise<string> {
    const u = new URL(String(rawUrl));
    const hosts = this.manifest.network?.hosts ?? [];
    if (u.protocol !== "https:" || !hosts.includes(u.hostname)) throw new Error(`hôte non autorisé : ${u.hostname}`);
    if (this.networkInFlight >= MAX_NETWORK_IN_FLIGHT) throw new Error("trop de requêtes réseau simultanées");
    this.networkInFlight++;
    try {
      return await invoke<string>("plugin_fetch", { id: this.manifest.id, url: u.toString(), kind });
    } finally {
      this.networkInFlight--;
    }
  }

  /** Writes a value of the plugin's private storage, within its quota (keys, size). */
  private store(prefix: string, key: string, value: string) {
    if (key.length === 0 || key.length > MAX_STORAGE_KEY_CHARS) throw new Error("nom de clé invalide");
    let keys = 0;
    let chars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(prefix) && k !== prefix + key) {
        keys++;
        chars += k.length + (localStorage.getItem(k)?.length ?? 0);
      }
    }
    if (keys + 1 > MAX_STORAGE_KEYS || chars + key.length + value.length > MAX_STORAGE_TOTAL_CHARS) {
      throw new Error("quota de stockage dépassé");
    }
    try {
      localStorage.setItem(prefix + key, value);
    } catch {
      throw new Error("stockage plein");
    }
  }

  private async library(p: Params) {
    const kind = KINDS.find((k) => k === p.kind);
    const text = typeof p.text === "string" ? p.text.slice(0, 100) : undefined;
    const limit = typeof p.limit === "number" ? Math.min(50, Math.max(1, Math.round(p.limit))) : 20;
    const items = await getServices().library.query({ kind, text, limit });
    return items.slice(0, limit).map(({ id, title, kind, year }) => ({ id, title, kind, year })); // not the file path
  }

  private ui(method: string, p: Params): true {
    const slot = p.slot;
    if (!isSlot(slot) || !this.manifest.slots?.includes(slot)) throw new Error(`zone non autorisée : ${String(slot)}`);
    const now = Date.now();
    if (now - this.uiWindow.start > 1000) this.uiWindow = { start: now, calls: 0 };
    if (++this.uiWindow.calls > MAX_UI_CALLS_PER_SECOND) throw new Error("trop de mises à jour de l'interface");

    const id = this.manifest.id;
    if (method === "ui.set") uiStore.set(id, slot, p.tree);
    else if (method === "ui.update") uiStore.update(id, slot, String(p.id), p.patch);
    else uiStore.remove(id, slot);
    return true;
  }
}
