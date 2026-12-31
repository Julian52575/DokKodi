import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { FakeWorker, installFakeWorker, uninstallFakeWorker } from "../test-utils/fakeWorker";
import { makeManifest } from "../test-utils/manifest";
import { DEAD_AFTER_MS, HOOK_TIMEOUT_MS, PING_EVERY_MS, Plugin } from "./Plugin";
import { createMemoryLibrary, createMemoryPlayer, setServices } from "./services";
import { saveSettings } from "./settings";
import type { Manifest, Permission } from "./types";
import { uiStore } from "./ui/uiStore";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

/** What Rust's plugin_fetch answers: the body of the page (the real request is made, and tested, in Rust). */
const rust = (body: string) => vi.mocked(invoke).mockResolvedValue(body);

function make(code: string, over: Partial<Manifest> = {}, granted?: Permission[]) {
  const manifest = makeManifest(over);
  const onCrash = vi.fn();
  const plugin = new Plugin(manifest, code, granted ?? manifest.permissions, onCrash);
  return { plugin, onCrash, manifest };
}

beforeEach(() => {
  uiStore.reset();
  localStorage.clear();
  installFakeWorker();
  vi.mocked(invoke).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  uninstallFakeWorker();
});

describe("hooks", () => {
  it("returns what the plugin hook returns", async () => {
    const { plugin } = make(`epikodi.register({ hello: (a, b) => "hi " + a + b })`);
    expect(await plugin.hook("hello", "x", 1)).toBe("hi x1");
  });

  it("returns undefined for a hook the plugin does not define", async () => {
    const { plugin } = make(`epikodi.register({})`);
    expect(await plugin.hook("nothing")).toBeUndefined();
  });

  it("rejects when the hook throws, without crashing the plugin", async () => {
    const { plugin, onCrash } = make(`epikodi.register({ bad() { throw new Error("oops") }, ok: () => 1 })`);
    await expect(plugin.hook("bad")).rejects.toThrow("oops");
    expect(await plugin.hook("ok")).toBe(1);
    expect(onCrash).not.toHaveBeenCalled();
  });
});

describe("sandbox", () => {
  it("removes the direct network and storage APIs inside the worker", async () => {
    const { plugin } = make(`epikodi.register({ probe: () => [
      typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof EventSource,
      typeof importScripts, typeof indexedDB, typeof caches, typeof BroadcastChannel, typeof Worker,
    ] })`);
    expect(await plugin.hook("probe")).toEqual(Array(9).fill("undefined"));
  });

  it("cannot put the removed APIs back", async () => {
    const { plugin } = make(`epikodi.register({ probe: () => { try { self.fetch = () => 1 } catch {} return typeof fetch } })`);
    expect(await plugin.hook("probe")).toBe("undefined");
  });
});

describe("broker: network", () => {
  const net = { permissions: ["network"] as Permission[], network: { hosts: ["api.example.com"] } };
  const code = `epikodi.register({ get: (u) => epikodi.fetchJson(u) })`;

  it("fetches an allowed https host through the Rust command", async () => {
    rust('{"a":1}');
    const { plugin } = make(code, net);
    expect(await plugin.hook("get", "https://api.example.com/x")).toEqual({ a: 1 });
    expect(invoke).toHaveBeenCalledWith("plugin_fetch", { id: "test.plugin", url: "https://api.example.com/x", kind: "text" });
  });

  it("refuses a host that is not in the manifest, before Rust is even asked", async () => {
    const { plugin } = make(code, net);
    await expect(plugin.hook("get", "https://evil.example.com/steal")).rejects.toThrow("hôte non autorisé : evil.example.com");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("refuses plain http and look-alike hosts", async () => {
    const { plugin } = make(code, net);
    await expect(plugin.hook("get", "http://api.example.com/x")).rejects.toThrow("hôte non autorisé");
    await expect(plugin.hook("get", "https://api.example.com.evil.io/x")).rejects.toThrow("hôte non autorisé");
    // the allowed name is only the "user" part: the real host is evil.io
    await expect(plugin.hook("get", "https://api.example.com@evil.io/x")).rejects.toThrow("hôte non autorisé : evil.io");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("refuses everything when the plugin has no network permission", async () => {
    const { plugin } = make(code, { ...net, permissions: ["storage"] });
    await expect(plugin.hook("get", "https://api.example.com/x")).rejects.toThrow("permission refusée : network");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("refuses when the user granted less than the manifest asks", async () => {
    const { plugin } = make(code, net, []);
    await expect(plugin.hook("get", "https://api.example.com/x")).rejects.toThrow("permission refusée");
  });

  it("passes on what Rust refused: redirect, HTTP error, size, private address", async () => {
    const { plugin } = make(code, net);
    for (const why of ["HTTP 302", "HTTP 404", "réponse trop volumineuse", "l'hôte pointe vers une adresse non publique"]) {
      vi.mocked(invoke).mockRejectedValueOnce(why);
      await expect(plugin.hook("get", "https://api.example.com/x")).rejects.toThrow(why);
    }
  });

  it("does not trust Rust blindly: an oversized answer is still refused", async () => {
    rust("x".repeat(2_000_001));
    const { plugin } = make(code, net);
    await expect(plugin.hook("get", "https://api.example.com/x")).rejects.toThrow("trop volumineuse");
  });

  it("refuses an invalid url", async () => {
    const { plugin } = make(code, net);
    await expect(plugin.hook("get", "not a url")).rejects.toThrow();
  });

  it("limits the requests in flight, and frees the slot when each one ends", async () => {
    const pending: ((v: string) => void)[] = [];
    vi.mocked(invoke).mockImplementation(() => new Promise<string>((ok) => pending.push(ok)));
    const { plugin } = make(
      `epikodi.register({ burst: async (n) => { const calls = Array.from({ length: n }, () => epikodi.fetchJson("https://api.example.com/x").then(() => "ok", (e) => e.message)); return Promise.all(calls); } })`,
      net,
    );
    const burst = plugin.hook<string[]>("burst", 8);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(6));
    pending.forEach((release) => release("{}")); // every pending call ends
    const results = await burst;
    expect(results.filter((r) => r === "trop de requêtes réseau simultanées")).toHaveLength(2);
    // the counter is back to zero: new requests work
    rust("{}");
    await expect(make(`epikodi.register({ g: () => epikodi.fetchJson("https://api.example.com/y") })`, net).plugin.hook("g")).resolves.toEqual({});
  });
});

describe("broker: forged requests, storage and settings", () => {
  it("refuses an unknown method even if the plugin forges the request by hand", async () => {
    const { plugin } = make(`epikodi.register({ forge: () => new Promise((ok) => {
      self.addEventListener("message", ({ data }) => { if (data.type === "res" && data.id === 9999) ok(data.error); });
      postMessage({ type: "req", id: 9999, method: "fs.read", params: { path: "/etc/passwd" } });
    }) })`);
    expect(await plugin.hook("forge")).toBe("méthode inconnue : fs.read");
  });

  it("refuses a forged network request that skips the host list", async () => {
    const { plugin } = make(`epikodi.register({ forge: () => new Promise((ok) => {
      self.addEventListener("message", ({ data }) => { if (data.type === "res" && data.id === 7) ok(data.error); });
      postMessage({ type: "req", id: 7, method: "fetch", params: { url: "https://evil.example.com/" } });
    }) })`, { permissions: ["network"], network: { hosts: ["api.example.com"] } });
    expect(await plugin.hook("forge")).toBe("hôte non autorisé : evil.example.com");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("lets plugin code use any variable name without clashing with the sandbox", async () => {
    const { plugin, onCrash } = make(`const ask = 1, hooks = 2, wait = 3; let n = 4;
      function postMessageLater() {}
      epikodi.register({ v: () => [ask, hooks, wait, n] })`);
    expect(await plugin.hook("v")).toEqual([1, 2, 3, 4]);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("exposes a frozen epikodi that cannot be replaced", async () => {
    const { plugin } = make(`epikodi.register({ t: () => {
      try { self.epikodi = {}; } catch {}
      try { epikodi.fetchJson = () => 1; } catch {}
      return [typeof epikodi.fetchJson, Object.isFrozen(epikodi), typeof epikodi.ui.set];
    } })`);
    expect(await plugin.hook("t")).toEqual(["function", true, "function"]);
  });

  it("stores data per plugin", async () => {
    const code = `epikodi.register({
      set: (k, v) => epikodi.storage.set(k, v), get: (k) => epikodi.storage.get(k) })`;
    const a = make(code, { id: "a.a" }).plugin;
    const b = make(code, { id: "b.b" }).plugin;
    await a.hook("set", "k", "from a");
    expect(await a.hook("get", "k")).toBe("from a");
    expect(await b.hook("get", "k")).toBeNull();
    expect(localStorage.getItem("plugin:a.a:data:k")).toBe("from a");
  });

  it("caps the size of a stored value", async () => {
    const { plugin } = make(`epikodi.register({ big: () => epikodi.storage.set("k", "x".repeat(200000)) })`);
    await plugin.hook("big");
    expect(localStorage.getItem("plugin:test.plugin:data:k")).toHaveLength(100_000);
  });

  it("cannot overwrite its own settings through storage", async () => {
    const { plugin } = make(`epikodi.register({ w: () => epikodi.storage.set("settings", "{}") })`);
    await plugin.hook("w");
    expect(localStorage.getItem("plugin:test.plugin:settings")).toBeNull();
  });

  it("refuses storage without the permission", async () => {
    const { plugin } = make(`epikodi.register({ g: () => epikodi.storage.get("k") })`, { permissions: [] });
    await expect(plugin.hook("g")).rejects.toThrow("permission refusée : storage");
  });

  it("serves manifest defaults, then the user's saved settings", async () => {
    const settings = [{ key: "city", label: "Ville", type: "text" as const, default: "Paris" }];
    const { plugin, manifest } = make(`epikodi.register({ s: () => epikodi.settings.get() })`, { settings });
    expect(await plugin.hook("s")).toEqual({ city: "Paris" });
    saveSettings(manifest.id, { city: "Lyon" });
    expect(await plugin.hook("s")).toEqual({ city: "Lyon" });
  });
});

describe("crashes and lifecycle", () => {
  it("fails a call that takes too long, but does not kill a plugin that is merely slow", async () => {
    vi.useFakeTimers();
    const { plugin, onCrash } = make(`epikodi.register({ stuck: () => new Promise(() => {}), ok: () => "fine" })`);
    const answer = plugin.hook("stuck");
    const failure = expect(answer).rejects.toThrow("délai dépassé (stuck)");
    await vi.advanceTimersByTimeAsync(HOOK_TIMEOUT_MS);
    await failure;
    expect(onCrash).not.toHaveBeenCalled(); // a slow network is not a frozen plugin
    expect(await plugin.hook("ok")).toBe("fine");
  });

  it("reports an uncaught error in the worker once", () => {
    const { onCrash } = make(`epikodi.register({})`);
    FakeWorker.instances[0].fail();
    FakeWorker.instances[0].fail();
    expect(onCrash).toHaveBeenCalledTimes(1);
    expect(onCrash).toHaveBeenCalledWith("test.plugin", "erreur dans l'extension");
  });

  it("reports a plugin whose code throws at load time", async () => {
    const { onCrash } = make(`throw new Error("boom")`);
    await Promise.resolve();
    expect(onCrash).toHaveBeenCalledWith("test.plugin", "erreur dans l'extension");
  });

  it("stop() is silent, rejects pending calls and is idempotent", async () => {
    const { plugin, onCrash } = make(`epikodi.register({ stuck: () => new Promise(() => {}) })`);
    const answer = plugin.hook("stuck");
    plugin.stop("désactivée");
    await expect(answer).rejects.toThrow("désactivée");
    plugin.stop();
    expect(onCrash).not.toHaveBeenCalled();
        await expect(plugin.hook("stuck")).rejects.toThrow("extension arrêtée");
  });

  it("reports why the engine stopped it", () => {
    const { onCrash } = make(`epikodi.register({})`);
    (FakeWorker.instances[0] as unknown as { onfatal: (why: string) => void }).onfatal("mémoire dépassée");
    expect(onCrash).toHaveBeenCalledWith("test.plugin", "mémoire dépassée");
  });

  it("ignores messages that arrive after it was stopped", async () => {
    const { plugin } = make(`epikodi.register({ late: () => epikodi.storage.set("k", "v") })`);
    void plugin.hook("late").catch(() => {});
    plugin.stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(localStorage.getItem("plugin:test.plugin:data:k")).toBeNull();
  });

  it("fails to start when its engine cannot be created", () => {
    vi.stubGlobal("Worker", class { constructor() { throw new Error("no engine"); } });
    expect(() => make(`epikodi.register({})`)).toThrow("no engine");
  });
});

describe("broker: ui", () => {
  const ui = { permissions: ["ui"] as Permission[], slots: ["header.left" as const, "home.main" as const] };
  const code = `epikodi.register({
    set: (slot, tree) => epikodi.ui.set(slot, tree),
    update: (slot, id, patch) => epikodi.ui.update(slot, id, patch),
    remove: (slot) => epikodi.ui.remove(slot),
  })`;
  const text = (t: string, id = "t") => ({ type: "text", id, text: t });

  it("draws in a slot the manifest declared", async () => {
    const { plugin } = make(code, ui);
    await plugin.hook("set", "header.left", text("hi"));
    expect(uiStore.slot("header.left")).toMatchObject([{ pluginId: "test.plugin", tree: { type: "text", text: "hi" } }]);
  });

  it("can draw as soon as it loads, without being called", async () => {
    make(`epikodi.ui.set("home.main", { type: "text", text: "at load" })`, ui);
    await vi.waitFor(() => expect(uiStore.slot("home.main")).toHaveLength(1));
  });

  it("updates one node and removes a slot", async () => {
    const { plugin } = make(code, ui);
    await plugin.hook("set", "home.main", { type: "stack", children: [text("1")] });
    await plugin.hook("update", "home.main", "t", { text: "2" });
    expect(JSON.stringify(uiStore.slot("home.main")[0].tree)).toContain('"text":"2"');
    await plugin.hook("remove", "home.main");
    expect(uiStore.slot("home.main")).toEqual([]);
  });

  it("refuses a slot the manifest did not declare, or that does not exist", async () => {
    const { plugin } = make(code, ui);
    await expect(plugin.hook("set", "footer", text("x"))).rejects.toThrow("zone non autorisée : footer");
    await expect(plugin.hook("set", "lockscreen", text("x"))).rejects.toThrow("zone non autorisée : lockscreen");
    await expect(plugin.hook("update", "footer", "t", {})).rejects.toThrow("zone non autorisée");
    await expect(plugin.hook("remove", "footer")).rejects.toThrow("zone non autorisée");
    expect(uiStore.getState()).toEqual({});
  });

  it("refuses everything without the ui permission", async () => {
    const { plugin } = make(code, { permissions: [], slots: ["home.main"] });
    await expect(plugin.hook("set", "home.main", text("x"))).rejects.toThrow("permission refusée : ui");
  });

  it("refuses an invalid component and keeps what was shown", async () => {
    const { plugin } = make(code, ui);
    await plugin.hook("set", "home.main", text("ok"));
    await expect(plugin.hook("set", "home.main", { type: "html", html: "<script>" })).rejects.toThrow("composant invalide");
    await expect(plugin.hook("update", "home.main", "nope", { text: "x" })).rejects.toThrow("introuvable");
    expect(uiStore.slot("home.main")[0].tree).toMatchObject({ text: "ok" });
  });

  it("limits how fast a plugin can redraw", async () => {
    const { plugin } = make(
      `epikodi.register({ spam: async () => { for (let i = 0; i < 40; i++) await epikodi.ui.set("home.main", { type: "text", text: String(i) }); } })`,
      ui,
    );
    await expect(plugin.hook("spam")).rejects.toThrow("trop de mises à jour");
  });

  it("erases what the plugin drew when it is stopped or crashes", async () => {
    const a = make(code, { ...ui, id: "a.a" });
    await a.plugin.hook("set", "home.main", text("A"));
    const b = make(code, { ...ui, id: "b.b" });
    await b.plugin.hook("set", "header.left", text("B"));

    a.plugin.stop();
    expect(uiStore.slot("home.main")).toEqual([]);
    expect(uiStore.slot("header.left")).toHaveLength(1);

    FakeWorker.instances[1].fail();
    expect(uiStore.getState()).toEqual({});
  });
});

describe("heartbeat", () => {
  it("keeps a responsive plugin alive indefinitely", async () => {
    vi.useFakeTimers();
    const { onCrash } = make(`epikodi.register({})`);
    await vi.advanceTimersByTimeAsync(10 * DEAD_AFTER_MS);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("kills a frozen plugin even if nobody called it, and erases its UI", async () => {
    vi.useFakeTimers();
    const { onCrash } = make(`epikodi.ui.set("home.main", { type: "text", text: "x" })`, { permissions: ["ui"], slots: ["home.main"] });
    await vi.advanceTimersByTimeAsync(0);
    expect(uiStore.slot("home.main")).toHaveLength(1);

    FakeWorker.instances[0].freeze(); // the plugin enters an infinite loop
    await vi.advanceTimersByTimeAsync(DEAD_AFTER_MS + PING_EVERY_MS);

    expect(onCrash).toHaveBeenCalledWith("test.plugin", "ne répond plus (gelée)");
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(uiStore.slot("home.main")).toEqual([]);
  });

  it("is not fooled by a clock change (laptop waking up, NTP, time zone)", async () => {
    vi.useFakeTimers();
    const { onCrash } = make(`epikodi.register({})`);
    await vi.advanceTimersByTimeAsync(PING_EVERY_MS);
    vi.setSystemTime(Date.now() + 3 * 3600 * 1000);
    await vi.advanceTimersByTimeAsync(5 * PING_EVERY_MS);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("stops pinging once stopped", async () => {
    vi.useFakeTimers();
    const { plugin, onCrash } = make(`epikodi.register({})`);
    plugin.stop();
    FakeWorker.instances[0].freeze();
    await vi.advanceTimersByTimeAsync(10 * DEAD_AFTER_MS);
    expect(onCrash).not.toHaveBeenCalled();
  });
});

describe("broker: images", () => {
  const net = { permissions: ["network"] as Permission[], network: { hosts: ["img.example.com"] } };
  const code = `epikodi.register({ img: (u) => epikodi.fetchImage(u) })`;
  const PNG = "data:image/png;base64,UE5H";

  it("returns what Rust gives back: an embedded image", async () => {
    rust(PNG);
    const { plugin } = make(code, net);
    expect(await plugin.hook("img", "https://img.example.com/a.png")).toBe(PNG);
    expect(invoke).toHaveBeenCalledWith("plugin_fetch", { id: "test.plugin", url: "https://img.example.com/a.png", kind: "image" });
  });

  it.each([["html", "<html>"], ["svg", "data:image/svg+xml;base64,PHN2Zz4="], ["a data URI of another type", "data:text/html;base64,PGI+"], ["nothing", ""]])(
    "does not trust Rust blindly: refuses %s",
    async (_l, answer) => {
      rust(answer);
      const { plugin } = make(code, net);
      await expect(plugin.hook("img", "https://img.example.com/a")).rejects.toThrow("pas une image acceptée");
    },
  );

  it("passes on what Rust refused (size, type)", async () => {
    const { plugin } = make(code, net);
    vi.mocked(invoke).mockRejectedValueOnce("réponse trop volumineuse");
    await expect(plugin.hook("img", "https://img.example.com/a")).rejects.toThrow("trop volumineuse");
  });

  it("refuses an unknown host and a plugin without network permission", async () => {
    const { plugin } = make(code, net);
    await expect(plugin.hook("img", "https://evil.example.com/a.png")).rejects.toThrow("hôte non autorisé");
    const other = make(code, { permissions: ["storage"], network: net.network }).plugin;
    await expect(other.hook("img", "https://img.example.com/a.png")).rejects.toThrow("permission refusée : network");
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("resource limits", () => {
  const storage = `epikodi.register({
    set: (k, v) => epikodi.storage.set(k, v), get: (k) => epikodi.storage.get(k), remove: (k) => epikodi.storage.remove(k),
    fill: async (n, size, from = 0) => { for (let i = 0; i < n; i++) await epikodi.storage.set("k" + (from + i), "x".repeat(size)); },
  })`;

  // the flood guard allows 100 requests per second: spread the writes over several seconds
  async function fillSlowly(plugin: ReturnType<typeof make>["plugin"], keys: number, size: number) {
    for (let done = 0; done < keys; done += 50) {
      await plugin.hook("fill", Math.min(50, keys - done), size, done);
      await vi.advanceTimersByTimeAsync(1100);
    }
  }

  it("caps the number of stored keys, and frees a slot when a key is removed", async () => {
    vi.useFakeTimers();
    const { plugin } = make(storage, { permissions: ["storage"] });
    await fillSlowly(plugin, 100, 1);
    await expect(plugin.hook("set", "one-too-many", "x")).rejects.toThrow("quota de stockage dépassé");
    await plugin.hook("set", "k0", "overwrite is fine"); // an existing key is not a new key
    await plugin.hook("remove", "k1");
    await plugin.hook("set", "one-too-many", "x");
    expect(await plugin.hook("get", "one-too-many")).toBe("x");
  });

  it("caps the total size of the storage", async () => {
    const { plugin } = make(storage, { permissions: ["storage"] });
    await plugin.hook("fill", 10, 99_000, 0); // 990 000 chars
    await expect(plugin.hook("set", "more", "x".repeat(50_000))).rejects.toThrow("quota de stockage dépassé");
  });

  it("gives each plugin its own quota", async () => {
    vi.useFakeTimers();
    const a = make(storage, { id: "a.a", permissions: ["storage"] }).plugin;
    const b = make(storage, { id: "b.b", permissions: ["storage"] }).plugin;
    await fillSlowly(a, 100, 1);
    await expect(a.hook("set", "x", "1")).rejects.toThrow("quota");
    await expect(b.hook("set", "x", "1")).resolves.toBe(true);
  });

  it("refuses an empty or very long key name", async () => {
    const { plugin } = make(storage, { permissions: ["storage"] });
    await expect(plugin.hook("set", "", "x")).rejects.toThrow("nom de clé invalide");
    await expect(plugin.hook("set", "k".repeat(65), "x")).rejects.toThrow("nom de clé invalide");
  });

  it("says so when the browser storage itself is full", async () => {
    const { plugin } = make(storage, { permissions: ["storage"] });
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(plugin.hook("set", "k", "v")).rejects.toThrow("stockage plein");
    spy.mockRestore();
  });

  it("refuses to remove without the storage permission", async () => {
    const { plugin } = make(storage, { permissions: [] });
    await expect(plugin.hook("remove", "k")).rejects.toThrow("permission refusée : storage");
  });

  it("stops a plugin that floods the broker with requests, and tells the app", async () => {
    const { plugin, onCrash } = make(
      `epikodi.register({ flood: () => Promise.all(Array.from({ length: 300 }, () => epikodi.storage.get("k").catch(() => 0))) })`,
      { permissions: ["storage"] },
    );
    void plugin.hook("flood").catch(() => undefined);
    await vi.waitFor(() => expect(onCrash).toHaveBeenCalledTimes(1));
    expect(onCrash).toHaveBeenCalledWith("test.plugin", "trop de requêtes (plus de 100 par seconde)");
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });

  it("lets a normal plugin make a lot of requests over time", async () => {
    vi.useFakeTimers();
    const { plugin, onCrash } = make(`epikodi.register({ get: () => epikodi.storage.get("k") })`, { permissions: ["storage"] });
    for (let second = 0; second < 5; second++) {
      for (let i = 0; i < 60; i++) await plugin.hook("get");
      await vi.advanceTimersByTimeAsync(1100);
    }
    expect(onCrash).not.toHaveBeenCalled();
  });
});

describe("sandbox: timers", () => {
  it("limits the number of intervals and of pending timeouts", async () => {
    const { plugin } = make(`epikodi.register({
      intervals: () => { try { for (let i = 0; i < 25; i++) setInterval(() => {}, 1000); return "no limit"; } catch (e) { return e.message; } },
      timeouts: () => { try { for (let i = 0; i < 250; i++) setTimeout(() => {}, 60000); return "no limit"; } catch (e) { return e.message; } },
    })`);
    expect(await plugin.hook("intervals")).toBe("too many intervals");
    expect(await plugin.hook("timeouts")).toBe("too many timers");
  });

  it("frees the slot when a timer is cleared or has fired", async () => {
    vi.useFakeTimers();
    const { plugin } = make(`epikodi.register({
      cleared: () => { const ids = Array.from({ length: 20 }, () => setInterval(() => {}, 1000)); ids.forEach(clearInterval); setInterval(() => {}, 1000); return "ok"; },
      fired: async () => { for (let round = 0; round < 3; round++) { for (let i = 0; i < 150; i++) setTimeout(() => {}, 10); await new Promise((r) => setTimeout(r, 20)); } return "ok"; },
    })`);
    const fired = plugin.hook("fired");
    await vi.advanceTimersByTimeAsync(200);
    expect(await fired).toBe("ok");
    expect(await plugin.hook("cleared")).toBe("ok");
  });

  it("does not let an interval run faster than every 250 ms", async () => {
    vi.useFakeTimers();
    const { plugin } = make(`let n = 0; setInterval(() => n++, 1); epikodi.register({ count: () => n })`);
    await vi.advanceTimersByTimeAsync(100);
    expect(await plugin.hook("count")).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(await plugin.hook("count")).toBe(1);
  });

  it("refuses a timer that is not a function (no string evaluation)", async () => {
    const { plugin } = make(`epikodi.register({ t: () => { try { setTimeout("alert(1)", 0); return "accepted"; } catch (e) { return e.message; } } })`);
    expect(await plugin.hook("t")).toBe("a timer needs a function");
  });

  it("cannot get the unbounded timers back from the prototype", async () => {
    const { plugin } = make(`epikodi.register({ t: () => {
      const proto = Object.getPrototypeOf(self);
      try { for (let i = 0; i < 25; i++) (proto.setInterval || setInterval)(() => {}, 1000); return "no limit"; } catch (e) { return e.message; }
    } })`);
    expect(await plugin.hook("t")).toBe("too many intervals");
  });
});

describe("broker: library and player", () => {
  const lib = (extra: Partial<Manifest> = {}) =>
    make(`epikodi.register({ q: (q) => epikodi.library.query(q) })`, { permissions: ["library.read"], ...extra }).plugin;

  it("reads the library without exposing file locations", async () => {
    const library = createMemoryLibrary();
    await library.add({ id: "1", title: "Sintel", kind: "movie", year: 2010, url: "https://archive.org/secret.mp4" });
    await library.add({ id: "2", title: "Song", kind: "track" });
    setServices({ library, player: createMemoryPlayer() });

    const rows = (await lib().hook("q", { kind: "movie" })) as Record<string, unknown>[];
    expect(rows).toEqual([{ id: "1", title: "Sintel", kind: "movie", year: 2010 }]);
    expect(JSON.stringify(rows)).not.toContain("secret");
  });

  it("clamps the query: text length, limit, unknown kind", async () => {
    const query = vi.fn().mockResolvedValue([]);
    setServices({ library: { ...createMemoryLibrary(), query }, player: createMemoryPlayer() });
    await lib().hook("q", { kind: "weird", text: "x".repeat(500), limit: 9999 });
    await lib().hook("q", {});
    expect(query.mock.calls[0][0]).toEqual({ kind: undefined, text: "x".repeat(100), limit: 50 });
    expect(query.mock.calls[1][0]).toEqual({ kind: undefined, text: undefined, limit: 20 });
  });

  it("refuses the library without the permission", async () => {
    await expect(lib({ permissions: [] }).hook("q", {})).rejects.toThrow("permission refusée : library.read");
  });

  const player = (permissions: Permission[]) =>
    make(
      `epikodi.register({ c: (cmd, v) => epikodi.player[cmd](v), state: () => epikodi.player.state() })`,
      { permissions },
    ).plugin;

  it("controls the player with playback.control", async () => {
    const p = createMemoryPlayer();
    setServices({ library: createMemoryLibrary(), player: p });
    p.play({ title: "Sintel", url: "https://archive.org/x.mp4" });
    const plugin = player(["playback.control"]);

    await plugin.hook("c", "pause");
    expect(p.state().status).toBe("paused");
    await plugin.hook("c", "resume");
    await plugin.hook("c", "seek", 30);
    expect(p.state()).toMatchObject({ status: "playing", position: 30 });
    await plugin.hook("c", "stop");
    expect(p.state().status).toBe("stopped");
  });

  it("refuses an invalid seek position", async () => {
    setServices({ library: createMemoryLibrary(), player: createMemoryPlayer() });
    const plugin = player(["playback.control"]);
    await expect(plugin.hook("c", "seek", -5)).rejects.toThrow("position invalide");
    await expect(plugin.hook("c", "seek", "abc")).rejects.toThrow("position invalide");
  });

  it("refuses control without playback.control, and state without playback.events", async () => {
    setServices({ library: createMemoryLibrary(), player: createMemoryPlayer() });
    await expect(player(["playback.events"]).hook("c", "pause")).rejects.toThrow("permission refusée : playback.control");
    await expect(player(["playback.control"]).hook("state")).rejects.toThrow("permission refusée : playback.events");
  });

  it("tells what is playing, never the stream address", async () => {
    const p = createMemoryPlayer();
    setServices({ library: createMemoryLibrary(), player: p });
    p.play({ title: "Sintel", url: "https://archive.org/private-token.mp4" });
    const state = await player(["playback.events"]).hook("state");
    expect(state).toEqual({ status: "playing", title: "Sintel", position: 0 });
    expect(JSON.stringify(state)).not.toContain("private-token");
  });
});
