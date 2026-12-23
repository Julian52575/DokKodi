import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { FakeWorker, installFakeWorker, uninstallFakeWorker } from "../test-utils/fakeWorker";
import { makeManifest } from "../test-utils/manifest";
import { uiStore } from "./ui/uiStore";
import {
  accept, deny, dispatchAction, emitPlaybackEvent, getGrant, installFile, isApproved, listInstalled, loadAll,
  notifySettingsChanged, pickAndInstall, pickCatalog, resolveMetadata, running, searchSources, statusOf, stopAll, uninstall,
} from "./loader";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const widget = (id: string, body: string) => ({
  manifest: makeManifest({ id, name: id, permissions: [] }),
  code: `epikodi.register({ getHomeItems: async () => ${body} })`,
});
const installedOnDisk = (...list: unknown[]) => vi.mocked(invoke).mockResolvedValue(list);

beforeEach(() => {
  uiStore.reset();
  localStorage.clear();
  installFakeWorker();
  vi.mocked(invoke).mockReset();
  vi.mocked(open).mockReset();
});
afterEach(() => {
  stopAll();
  uninstallFakeWorker();
});

describe("consent", () => {
  it("is not approved until the user accepts", () => {
    const m = makeManifest({ permissions: ["storage"] });
    expect(getGrant(m.id)).toBeNull();
    expect(isApproved(m)).toBe(false);
    accept(m);
    expect(isApproved(m)).toBe(true);
  });

  it("lets a plugin with no permission be accepted (and so run)", () => {
    const m = makeManifest({ permissions: [] });
    accept(m);
    expect(isApproved(m)).toBe(true);
  });

  it("asks again when an update wants a new permission or a new host", () => {
    const v1 = makeManifest({ permissions: ["network"], network: { hosts: ["a.example.com"] } });
    accept(v1);
    expect(isApproved({ ...v1, permissions: ["network", "storage"] })).toBe(false);
    expect(isApproved({ ...v1, network: { hosts: ["a.example.com", "b.example.com"] } })).toBe(false);
    expect(isApproved({ ...v1, version: "2.0.0" })).toBe(true);
  });

  it("asks again when an update wants a new slot", () => {
    const v1 = makeManifest({ permissions: ["ui"], slots: ["header.left"] });
    accept(v1);
    expect(isApproved({ ...v1, slots: ["header.left", "footer"] })).toBe(false);
    expect(isApproved({ ...v1, slots: [] })).toBe(true);
  });

  it("deny() withdraws the consent", () => {
    const m = makeManifest();
    accept(m);
    deny(m.id);
    expect(isApproved(m)).toBe(false);
  });

  it.each([["garbage", "{nope"], ["old array format", '["network"]'], ["old format without slots", '{"permissions":[],"hosts":[]}'], ["wrong shape", '{"permissions":1,"hosts":[]}'], ["null", "null"]])(
    "treats a %s grant as no consent",
    (_l, raw) => {
      localStorage.setItem("granted:test.plugin", raw);
      expect(getGrant("test.plugin")).toBeNull();
    },
  );
});

describe("listInstalled / install", () => {
  it("skips plugins whose manifest is invalid", async () => {
    installedOnDisk(widget("good.one", "[]"), { manifest: { id: "bad" }, code: "" });
    expect((await listInstalled()).map((p) => p.manifest.id)).toEqual(["good.one"]);
  });

  it("returns null when the user cancels the file picker", async () => {
    vi.mocked(open).mockResolvedValue(null);
    expect(await pickAndInstall()).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("installs the chosen file and returns the parsed manifest", async () => {
    vi.mocked(open).mockResolvedValue("/tmp/a.epkg");
    vi.mocked(invoke).mockResolvedValue(makeManifest({ id: "a.b" }));
    expect((await pickAndInstall())?.id).toBe("a.b");
    expect(invoke).toHaveBeenCalledWith("install_plugin", { path: "/tmp/a.epkg" });
  });

  it("rejects an installed manifest that fails validation", async () => {
    vi.mocked(open).mockResolvedValue("/tmp/a.epkg");
    vi.mocked(invoke).mockResolvedValue({ id: "x" });
    await expect(pickAndInstall()).rejects.toThrow();
  });
});

describe("loadAll", () => {
  it("starts only the plugins the user accepted", async () => {
    const a = widget("a.a", "[]");
    const b = widget("b.b", "[]");
    installedOnDisk(a, b);
    accept(a.manifest);

    const list = await loadAll(vi.fn());
    expect(list).toHaveLength(2);
    expect([...running.keys()]).toEqual(["a.a"]);
    expect(statusOf(a.manifest)).toBe("running");
    expect(statusOf(b.manifest)).toBe("needs-approval");
  });

  it("reports a plugin whose Worker cannot start, and keeps loading the others", async () => {
    const a = widget("a.a", "[]");
    const b = widget("b.b", "[]");
    installedOnDisk(a, b);
    accept(a.manifest);
    accept(b.manifest);
    let calls = 0;
    const Real = FakeWorker;
    vi.stubGlobal("Worker", class extends Real {
      constructor(url: string) {
        if (++calls === 1) throw new Error("CSP");
        super(url);
      }
    });
    const onCrash = vi.fn();
    await loadAll(onCrash);
    expect(onCrash).toHaveBeenCalledWith("a.a", "CSP");
    expect([...running.keys()]).toEqual(["b.b"]);
  });

  it("forgets a plugin that crashed and tells the app", async () => {
    const a = widget("a.a", "[]");
    installedOnDisk(a);
    accept(a.manifest);
    const onCrash = vi.fn();
    await loadAll(onCrash);
    FakeWorker.instances[0].fail();
    expect(onCrash).toHaveBeenCalledWith("a.a", "erreur dans l'extension");
    expect(running.size).toBe(0);
    expect(statusOf(a.manifest)).toBe("stopped");
  });

  it("never leaks a worker when reloads overlap", async () => {
    const a = widget("a.a", "[]");
    installedOnDisk(a);
    accept(a.manifest);
    await Promise.all([loadAll(vi.fn()), loadAll(vi.fn()), loadAll(vi.fn())]);
    expect(FakeWorker.alive).toHaveLength(1);
  });

  it("keeps working after a failed reload", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("disk"));
    await expect(loadAll(vi.fn())).rejects.toThrow("disk");
    installedOnDisk();
    await expect(loadAll(vi.fn())).resolves.toEqual([]);
  });
});

describe("uninstall", () => {
  it("stops the plugin and erases its consent and data", async () => {
    const a = widget("a.a", "[]");
    installedOnDisk(a);
    accept(a.manifest);
    await loadAll(vi.fn());
    localStorage.setItem("plugin:a.a:data:k", "v");
    localStorage.setItem("plugin:a.a:settings", "{}");
    localStorage.setItem("plugin:a.ab:data:k", "other plugin");

    await uninstall("a.a");

    expect(invoke).toHaveBeenCalledWith("uninstall_plugin", { id: "a.a" });
    expect(running.size).toBe(0);
    expect(FakeWorker.alive).toHaveLength(0);
    expect(getGrant("a.a")).toBeNull();
    expect(localStorage.getItem("plugin:a.a:data:k")).toBeNull();
    expect(localStorage.getItem("plugin:a.ab:data:k")).toBe("other plugin");
  });

  it("works for a plugin that was not running", async () => {
    await uninstall("never.started");
    expect(invoke).toHaveBeenCalledWith("uninstall_plugin", { id: "never.started" });
  });
});

describe("talking to a running plugin", () => {
  const storing = (id: string) => ({
    manifest: makeManifest({ id, permissions: ["storage"] }),
    code: `epikodi.register({
      onAction: (a) => epikodi.storage.set("last", "action:" + a),
      onSettingsChanged: () => epikodi.storage.set("last", "settings"),
      boom: () => 1,
    })`,
  });

  it("delivers a pressed button to the plugin's onAction", async () => {
    const p = storing("a.a");
    installedOnDisk(p);
    accept(p.manifest);
    await loadAll(vi.fn());
    await dispatchAction("a.a", "refresh");
    expect(localStorage.getItem("plugin:a.a:data:last")).toBe("action:refresh");
  });

  it("tells the plugin that its settings changed", async () => {
    const p = storing("a.a");
    installedOnDisk(p);
    accept(p.manifest);
    await loadAll(vi.fn());
    await notifySettingsChanged("a.a");
    expect(localStorage.getItem("plugin:a.a:data:last")).toBe("settings");
  });

  it("ignores plugins that are not running, and hooks that throw", async () => {
    await expect(dispatchAction("ghost", "x")).resolves.toBeUndefined();
    await expect(notifySettingsChanged("ghost")).resolves.toBeUndefined();

    const bad = { manifest: makeManifest({ id: "b.b", permissions: [] }), code: `epikodi.register({ onAction() { throw new Error("x") } })` };
    installedOnDisk(bad);
    accept(bad.manifest);
    await loadAll(vi.fn());
    await expect(dispatchAction("b.b", "x")).resolves.toBeUndefined();
    expect(running.has("b.b")).toBe(true); // an error in a hook is not a crash
  });
});

const GOOD = { id: "1", title: "Sintel", license: "CC BY", streamUrl: "https://h.example.com/x.mp4" };
const source = (id: string, body: string) => ({
  manifest: makeManifest({ id, name: id, type: "source", permissions: ["network"], network: { hosts: ["h.example.com"] } }),
  code: `epikodi.register({ search: async (q) => (${body}) })`,
});
const metadata = (id: string, body: string) => ({
  manifest: makeManifest({ id, name: id, type: "metadata", permissions: [] }),
  code: `epikodi.register({ getMetadata: async (q) => (${body}) })`,
});
async function start(...plugins: { manifest: ReturnType<typeof makeManifest>; code: string }[]) {
  installedOnDisk(...plugins);
  plugins.forEach((p) => accept(p.manifest));
  await loadAll(vi.fn());
}

describe("catalog and file install", () => {
  it("installs a file given its path", async () => {
    vi.mocked(invoke).mockResolvedValue(makeManifest({ id: "a.b" }));
    expect((await installFile("/x/a.epkg")).id).toBe("a.b");
    expect(invoke).toHaveBeenCalledWith("install_plugin", { path: "/x/a.epkg" });
  });

  it("lists the packages of the chosen folder, without the invalid ones", async () => {
    vi.mocked(open).mockResolvedValue("/catalog");
    vi.mocked(invoke).mockResolvedValue([
      { path: "/catalog/a.epkg", manifest: makeManifest({ id: "a.b" }) },
      { path: "/catalog/bad.epkg", manifest: { id: "x" } },
    ]);
    const entries = await pickCatalog();
    expect(entries?.map((e) => e.manifest.id)).toEqual(["a.b"]);
    expect(open).toHaveBeenCalledWith({ directory: true });
    expect(invoke).toHaveBeenCalledWith("list_catalog", { dir: "/catalog" });
  });

  it("returns null when the folder picker is cancelled", async () => {
    vi.mocked(open).mockResolvedValue(null);
    expect(await pickCatalog()).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("themes", () => {
  it("are listed but never started: they have no code", async () => {
    const theme = { manifest: makeManifest({ id: "t.t", type: "theme", permissions: [], theme: undefined }), code: "" };
    installedOnDisk(theme);
    accept(theme.manifest);
    await loadAll(vi.fn());
    expect(running.size).toBe(0);
    expect(FakeWorker.instances).toHaveLength(0);
  });
});

describe("searchSources", () => {
  it("asks every running source and keeps only clean results", async () => {
    await start(
      source("a.a", `[{ id: "1", title: q, license: "CC BY", streamUrl: "https://h.example.com/x.mp4" }, { id: "2", title: "x", streamUrl: "https://h.example.com/y.mp4" }]`),
      source("b.b", `[{ ...${JSON.stringify(GOOD)}, streamUrl: "https://evil.example.com/z.mp4" }]`),
    );
    const answers = await searchSources("Sintel");
    expect(answers.map((a) => [a.pluginId, a.results.length])).toEqual([["a.a", 1], ["b.b", 0]]);
    expect(answers[0].results[0].title).toBe("Sintel"); // the second one has no license, the stream of b.b is on another host
  });

  it("reports a failing source and still returns the others", async () => {
    await start(source("a.a", `(() => { throw new Error("API down") })()`), source("b.b", `[${JSON.stringify(GOOD)}]`));
    const [a, b] = await searchSources("x");
    expect(a.error).toContain("API down");
    expect(a.results).toEqual([]);
    expect(b.results).toHaveLength(1);
  });

  it("does not ask plugins of other types, and cuts a very long query", async () => {
    await start(source("a.a", `[{ ...${JSON.stringify(GOOD)}, title: String(q.length) }]`), metadata("m.m", "null"));
    const answers = await searchSources("x".repeat(1000));
    expect(answers).toHaveLength(1);
    expect(answers[0].results[0].title).toBe("200");
  });

  it("is empty when no source is running", async () => {
    expect(await searchSources("x")).toEqual([]);
  });
});

describe("resolveMetadata", () => {
  it("returns the first useful answer, trying providers in order", async () => {
    await start(metadata("a.a", "null"), metadata("b.b", `{ title: q.title, overview: "from b" }`), metadata("c.c", `{ title: "from c" }`));
    const answer = await resolveMetadata({ title: "Sintel", kind: "movie" });
    expect(answer?.pluginId).toBe("b.b");
    expect(answer?.metadata).toMatchObject({ title: "Sintel", overview: "from b", cast: [] });
  });

  it("skips a provider that fails or answers nonsense", async () => {
    await start(metadata("a.a", `(() => { throw new Error("x") })()`), metadata("b.b", `"nonsense"`), metadata("c.c", `{ title: "ok" }`));
    expect((await resolveMetadata({ title: "x", kind: "movie" }))?.pluginId).toBe("c.c");
  });

  it("is null without a title or without any provider", async () => {
    await start(metadata("a.a", `{ title: "x" }`));
    expect(await resolveMetadata({ title: "", kind: "movie" })).toBeNull();
    stopAll();
    expect(await resolveMetadata({ title: "x", kind: "movie" })).toBeNull();
  });
});

describe("emitPlaybackEvent", () => {
  const listener = (id: string, permissions: ("playback.events" | "storage")[]) => ({
    manifest: makeManifest({ id, permissions }),
    code: `epikodi.register({ onPlaybackEvent: (e) => epikodi.storage.set("seen", e.kind + ":" + e.title) })`,
  });

  it("reaches only the plugins that asked for playback.events", async () => {
    await start(listener("a.a", ["playback.events", "storage"]), listener("b.b", ["storage"]));
    emitPlaybackEvent({ kind: "play", title: "Sintel", position: 0 });
    await vi.waitFor(() => expect(localStorage.getItem("plugin:a.a:data:seen")).toBe("play:Sintel"));
    expect(localStorage.getItem("plugin:b.b:data:seen")).toBeNull();
  });

  it("does not break when a listener throws", async () => {
    const bad = { manifest: makeManifest({ id: "c.c", permissions: ["playback.events"] }), code: `epikodi.register({ onPlaybackEvent() { throw new Error("x") } })` };
    await start(bad);
    expect(() => emitPlaybackEvent({ kind: "stop", position: 0 })).not.toThrow();
  });
});

describe("incremental reload: only what changed is touched", () => {
  const draws = (id: string, text: string, version = "1.0.0") => ({
    manifest: makeManifest({ id, name: id, version, permissions: ["ui"], slots: ["home.main"] }),
    code: `epikodi.ui.set("home.main", { type: "text", text: "${text}" })`,
  });
  const shown = () => uiStore.slot("home.main").map((c) => c.pluginId);

  async function runBoth() {
    const a = draws("a.a", "A");
    const b = draws("b.b", "B");
    installedOnDisk(a, b);
    accept(a.manifest);
    accept(b.manifest);
    await loadAll(vi.fn());
    await vi.waitFor(() => expect(shown()).toEqual(["a.a", "b.b"]));
    return { a, b };
  }

  it("does not restart a plugin that is running and unchanged", async () => {
    await runBoth();
    const [pa, pb] = [running.get("a.a"), running.get("b.b")];
    await loadAll(vi.fn());
    await loadAll(vi.fn());
    expect(running.get("a.a")).toBe(pa);
    expect(running.get("b.b")).toBe(pb);
    expect(FakeWorker.instances).toHaveLength(2); // no new worker
    expect(FakeWorker.alive).toHaveLength(2);
    expect(shown()).toEqual(["a.a", "b.b"]); // nothing flickered
  });

  it("disabling one plugin leaves the others untouched", async () => {
    await runBoth();
    const pb = running.get("b.b");
    deny("a.a");
    await loadAll(vi.fn());

    expect([...running.keys()]).toEqual(["b.b"]);
    expect(running.get("b.b")).toBe(pb);
    expect(FakeWorker.instances).toHaveLength(2);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(FakeWorker.instances[1].terminated).toBe(false);
    expect(shown()).toEqual(["b.b"]); // only A's UI went away
  });

  it("enabling one plugin starts only that one", async () => {
    const a = draws("a.a", "A");
    const b = draws("b.b", "B");
    installedOnDisk(a, b);
    accept(a.manifest);
    await loadAll(vi.fn());
    const pa = running.get("a.a");

    accept(b.manifest);
    await loadAll(vi.fn());

    expect(running.get("a.a")).toBe(pa);
    expect(FakeWorker.instances).toHaveLength(2); // exactly one new worker
    await vi.waitFor(() => expect(shown()).toEqual(["a.a", "b.b"]));
  });

  it("restarts only the plugin that was updated (new code or new version)", async () => {
    const { b } = await runBoth();
    const pb = running.get("b.b");
    const a2 = draws("a.a", "A v2", "2.0.0");
    installedOnDisk(a2, b);

    await loadAll(vi.fn());

    expect(running.get("b.b")).toBe(pb);
    expect(FakeWorker.instances).toHaveLength(3);
    expect(FakeWorker.instances[0].terminated).toBe(true); // old A
    expect(FakeWorker.instances[1].terminated).toBe(false); // B untouched
    await vi.waitFor(() => expect(JSON.stringify(uiStore.slot("home.main")[0].tree)).toContain("A v2"));
  });

  it("restarts a plugin whose manifest alone changed", async () => {
    const { a, b } = await runBoth();
    installedOnDisk({ ...a, manifest: { ...a.manifest, version: "1.0.1" } }, b);
    await loadAll(vi.fn());
    expect(FakeWorker.instances).toHaveLength(3);
  });

  it("stops a plugin that disappeared from the disk", async () => {
    const { b } = await runBoth();
    installedOnDisk(b);
    await loadAll(vi.fn());
    expect([...running.keys()]).toEqual(["b.b"]);
    expect(shown()).toEqual(["b.b"]);
  });

  it("does not restart a crashed plugin on an unrelated reload, but does once the user acts on it", async () => {
    const { a } = await runBoth();
    const onCrash = vi.fn();
    FakeWorker.instances[0].fail(); // A crashes
    await loadAll(onCrash);
    await loadAll(onCrash);
    expect(running.has("a.a")).toBe(false);
    expect(FakeWorker.instances).toHaveLength(2); // not retried

    accept(a.manifest); // the user clicks "Activer"
    await loadAll(onCrash);
    expect(running.has("a.a")).toBe(true);
    expect(FakeWorker.instances).toHaveLength(3);
  });

  it("gives a crashed plugin another chance when a new version is installed", async () => {
    const { a } = await runBoth();
    FakeWorker.instances[0].fail();
    vi.mocked(invoke).mockResolvedValue(a.manifest);
    await installFile("/x/a.epkg");
    installedOnDisk(a);
    await loadAll(vi.fn());
    expect(running.has("a.a")).toBe(true);
  });

  it("reports a Worker that cannot start only once, not at every reload", async () => {
    const a = draws("a.a", "A");
    installedOnDisk(a);
    accept(a.manifest);
    vi.stubGlobal("Worker", class { constructor() { throw new Error("CSP"); } });
    const onCrash = vi.fn();
    await loadAll(onCrash);
    await loadAll(onCrash);
    expect(onCrash).toHaveBeenCalledTimes(1);
  });
});

describe("consent is mirrored to Rust, which enforces the network by itself", () => {
  const net = (id: string) => ({
    manifest: makeManifest({ id, name: id, permissions: ["network", "ui"], slots: ["home.main"], network: { hosts: ["api.example.com", "cdn.example.com"] } }),
    code: `epikodi.register({})`,
  });
  const grantsSent = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "sync_grants").map(([, args]) => (args as { grants: unknown }).grants);

  it("sends exactly what the user accepted, before any plugin starts", async () => {
    const a = net("a.a");
    const b = net("b.b");
    installedOnDisk(a, b);
    accept(a.manifest); // b is NOT accepted
    await loadAll(vi.fn());
    expect(grantsSent()[grantsSent().length - 1]).toEqual({
      "a.a": { permissions: ["network", "ui"], hosts: ["api.example.com", "cdn.example.com"], slots: ["home.main"] },
    });
    const calls = vi.mocked(invoke).mock.calls.map(([cmd]) => cmd);
    expect(calls.indexOf("sync_grants")).toBeGreaterThan(calls.indexOf("list_plugins"));
  });

  it("takes the consent back as soon as the plugin is disabled", async () => {
    const a = net("a.a");
    installedOnDisk(a);
    accept(a.manifest);
    await loadAll(vi.fn());
    deny("a.a");
    await loadAll(vi.fn());
    expect(grantsSent()[grantsSent().length - 1]).toEqual({});
  });

  it("does not start anything when Rust cannot record the consent (fails closed)", async () => {
    const a = net("a.a");
    accept(a.manifest);
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "sync_grants") throw new Error("disque plein");
      return [a];
    });
    await expect(loadAll(vi.fn())).rejects.toThrow("disque plein");
    expect(running.size).toBe(0);
    expect(FakeWorker.instances).toHaveLength(0);
  });
});

describe("code that loads remote code is refused", () => {
  it.each([
    ["import()", `import("https://evil.example.com/x.js")`],
    ["import ()", `import ("https://evil.example.com/x.js")`],
    ["import.meta", `console.log(import.meta.url)`],
  ])("%s", async (_l, code) => {
    const bad = { manifest: makeManifest({ id: "bad.one", permissions: [] }), code };
    installedOnDisk(bad);
    accept(bad.manifest);
    const onCrash = vi.fn();
    await loadAll(onCrash);
    expect(onCrash).toHaveBeenCalledWith("bad.one", "import() est interdit dans une extension");
    expect(running.size).toBe(0);
    expect(FakeWorker.instances).toHaveLength(0);
    await loadAll(onCrash); // reported once, not at every reload
    expect(onCrash).toHaveBeenCalledTimes(1);
  });

  it("does not refuse ordinary words", async () => {
    const ok = { manifest: makeManifest({ id: "ok.one", permissions: [] }), code: `const important = 1; const reimport = 2; epikodi.register({})` };
    installedOnDisk(ok);
    accept(ok.manifest);
    await loadAll(vi.fn());
    expect(running.has("ok.one")).toBe(true);
  });
});
