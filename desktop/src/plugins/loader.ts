import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { sanitizeMetadata, sanitizeMetadataQuery, sanitizeSourceResults, type Metadata, type MetadataQuery, type SourceResult } from "./hooks";
import { Plugin } from "./Plugin";
import type { PlaybackEvent } from "./services";
import { parseManifest, type Installed, type Manifest, type Permission, type Slot } from "./types";

export const running = new Map<string, Plugin>();
<<<<<<< HEAD
// What each running plugin was started from (manifest + code): a change means it must restart.
const signatures = new Map<string, string>();
// Plugins that crashed. An unrelated reload does not restart them (they would crash again and
// repeat the message); acting on them (activate, update, uninstall) gives them another chance.
const failed = new Set<string>();
const signature = (m: Manifest, code: string) => `${JSON.stringify(m)}\u0000${code}`;
=======
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3

// ───────── consent: what the user accepted for each plugin ─────────
type Grant = { permissions: Permission[]; hosts: string[]; slots: Slot[] };
const grantKey = (id: string) => `granted:${id}`;

export function getGrant(id: string): Grant | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(grantKey(id)) ?? "null");
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const g = raw as Partial<Grant>;
    return Array.isArray(g.permissions) && Array.isArray(g.hosts) && Array.isArray(g.slots) ? (g as Grant) : null;
  } catch {
    return null;
  }
}

/** True when the user accepted every permission, host and slot the plugin asks for now. */
export function isApproved(m: Manifest): boolean {
  const g = getGrant(m.id);
  const hosts = m.network?.hosts ?? [];
  const slots = m.slots ?? [];
  return (
    !!g &&
    m.permissions.every((p) => g.permissions.includes(p)) &&
    hosts.every((h) => g.hosts.includes(h)) &&
    slots.every((sl) => g.slots.includes(sl))
  );
}

export function accept(m: Manifest) {
<<<<<<< HEAD
  failed.delete(m.id); // the user acts on it: give it another chance
  const grant: Grant = { permissions: m.permissions, hosts: m.network?.hosts ?? [], slots: m.slots ?? [] };
  localStorage.setItem(grantKey(m.id), JSON.stringify(grant));
}
export function deny(id: string) {
  failed.delete(id);
  localStorage.removeItem(grantKey(id));
}
=======
  const grant: Grant = { permissions: m.permissions, hosts: m.network?.hosts ?? [], slots: m.slots ?? [] };
  localStorage.setItem(grantKey(m.id), JSON.stringify(grant));
}
export const deny = (id: string) => localStorage.removeItem(grantKey(id));
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3

export type Status = "running" | "needs-approval" | "stopped";
export const statusOf = (m: Manifest): Status =>
  running.has(m.id) ? "running" : isApproved(m) ? "stopped" : "needs-approval";

// ───────── install / list / remove ─────────
export async function listInstalled(): Promise<Installed[]> {
  const raw = await invoke<{ manifest: unknown; code: string }[]>("list_plugins");
  const out: Installed[] = [];
  for (const r of raw) {
    try {
      out.push({ manifest: parseManifest(r.manifest), code: r.code });
    } catch {
      // a broken plugin must not hide the others
    }
  }
  return out;
}

/** Installs a .epkg file (without running it). Returns its manifest. */
<<<<<<< HEAD
export async function installFile(path: string): Promise<Manifest> {
  const manifest = parseManifest(await invoke("install_plugin", { path }));
  failed.delete(manifest.id); // a new version may fix what crashed
  return manifest;
}
=======
export const installFile = async (path: string): Promise<Manifest> => parseManifest(await invoke("install_plugin", { path }));
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3

/** Picks a .epkg and installs it. Returns its manifest, or null if cancelled. */
export async function pickAndInstall(): Promise<Manifest | null> {
  const path = await open({ filters: [{ name: "Extension", extensions: ["epkg"] }] });
  return typeof path === "string" ? installFile(path) : null;
}

export type CatalogEntry = { path: string; manifest: Manifest };

/** Picks a folder of .epkg files (a local catalog) and lists what it offers. Returns null if cancelled. */
export async function pickCatalog(): Promise<CatalogEntry[] | null> {
  const dir = await open({ directory: true });
  if (typeof dir !== "string") return null;
  const raw = await invoke<{ path: string; manifest: unknown }[]>("list_catalog", { dir });
  const out: CatalogEntry[] = [];
  for (const r of raw) {
    try {
      out.push({ path: r.path, manifest: parseManifest(r.manifest) });
    } catch {
      // an invalid package is simply not offered
    }
  }
  return out;
}

export async function uninstall(id: string) {
  running.get(id)?.stop();
  running.delete(id);
<<<<<<< HEAD
  signatures.delete(id);
  failed.delete(id);
=======
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
  await invoke("uninstall_plugin", { id });
  deny(id);
  const prefix = `plugin:${id}:`;
  Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .forEach((k) => localStorage.removeItem(k));
}

// ───────── running plugins ─────────
export function stopAll(why = "arrêtée") {
  running.forEach((p) => p.stop(why));
  running.clear();
<<<<<<< HEAD
  signatures.clear();
  failed.clear();
=======
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
}

type CrashHandler = (id: string, why: string) => void;

<<<<<<< HEAD
/** Brings the running plugins in line with the disk and the consent, touching only what changed. */
async function reconcile(onCrash: CrashHandler): Promise<Installed[]> {
  const list = await listInstalled();
  // a theme is data: nothing runs
  const wanted = new Map(list.filter((p) => p.manifest.type !== "theme" && isApproved(p.manifest)).map((p) => [p.manifest.id, p]));

  // 1. stop what must not run anymore (disabled, removed) or must be replaced (new version)
  for (const [id, plugin] of running) {
    const want = wanted.get(id);
    if (!want || signatures.get(id) !== signature(want.manifest, want.code)) {
      plugin.stop();
      running.delete(id);
      signatures.delete(id);
    }
  }

  // 2. start what must run and is not running yet; the others are left alone
  for (const [id, { manifest, code }] of wanted) {
    if (running.has(id) || failed.has(id)) continue;
    try {
      const plugin = new Plugin(manifest, code, manifest.permissions, (pid, why) => {
        running.delete(pid);
        signatures.delete(pid);
        failed.add(pid);
        onCrash(pid, why);
      });
      running.set(id, plugin);
      signatures.set(id, signature(manifest, code));
    } catch (e) {
      failed.add(id);
      onCrash(id, e instanceof Error ? e.message : String(e));
=======
async function doLoadAll(onCrash: CrashHandler): Promise<Installed[]> {
  stopAll("rechargement");
  const list = await listInstalled();
  for (const { manifest, code } of list) {
    if (manifest.type === "theme" || !isApproved(manifest)) continue; // a theme is data, nothing runs
    try {
      const plugin = new Plugin(manifest, code, manifest.permissions, (id, why) => {
        running.delete(id);
        onCrash(id, why);
      });
      running.set(manifest.id, plugin);
    } catch (e) {
      onCrash(manifest.id, e instanceof Error ? e.message : String(e));
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
    }
  }
  return list;
}

<<<<<<< HEAD
// Two syncs at once (React StrictMode, double click) would start a plugin twice: run them one by one.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Starts the plugins whose permissions were accepted, stops the others, restarts the ones that were
 * updated. A plugin that is running and unchanged is NOT touched (no flicker, no lost state).
 * Returns what is installed.
 */
export function loadAll(onCrash: CrashHandler): Promise<Installed[]> {
  const run = queue.then(() => reconcile(onCrash));
=======
// Two reloads at once (React StrictMode, double click) would leak workers: run them one by one.
let queue: Promise<unknown> = Promise.resolve();

/** (Re)starts every plugin whose permissions were accepted. Returns what is installed. */
export function loadAll(onCrash: CrashHandler): Promise<Installed[]> {
  const run = queue.then(() => doLoadAll(onCrash));
>>>>>>> 5b60dddda164bfdd95dfe3ddbea467ccf1d62fd3
  queue = run.catch(() => undefined);
  return run;
}

// ───────── talking to a running plugin ─────────
/** A button, list item or input of the plugin was used: call its `onAction(action, value)` hook. */
export async function dispatchAction(pluginId: string, action: string, value?: string) {
  try {
    await running.get(pluginId)?.hook("onAction", action, value);
  } catch {
    // a plugin that throws or times out is already handled (crash message) by Plugin itself
  }
}

/** The user saved new settings: let the plugin redraw itself, without restarting it. */
export async function notifySettingsChanged(pluginId: string) {
  try {
    await running.get(pluginId)?.hook("onSettingsChanged");
  } catch {
    // same as above
  }
}

// ───────── what the app asks of plugins by type ─────────
const ofType = (type: Manifest["type"]) => [...running.values()].filter((p) => p.manifest.type === type);

export type SourceAnswer = { pluginId: string; name: string; results: SourceResult[]; error?: string };

/** Asks every running `source` plugin to search. One failing source does not hide the others. */
export async function searchSources(query: string): Promise<SourceAnswer[]> {
  return Promise.all(
    ofType("source").map(async (p): Promise<SourceAnswer> => {
      const base = { pluginId: p.manifest.id, name: p.manifest.name };
      try {
        const raw = await p.hook("search", query.slice(0, 200));
        return { ...base, results: sanitizeSourceResults(raw, p.manifest.network?.hosts ?? []) };
      } catch (e) {
        return { ...base, results: [], error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
}

export type MetadataAnswer = { pluginId: string; name: string; metadata: Metadata };

/** Asks the `metadata` plugins one after the other; the first useful answer wins. */
export async function resolveMetadata(query: MetadataQuery): Promise<MetadataAnswer | null> {
  const q = sanitizeMetadataQuery(query);
  if (!q.title) return null;
  for (const p of ofType("metadata")) {
    try {
      const metadata = sanitizeMetadata(await p.hook("getMetadata", q));
      if (metadata) return { pluginId: p.manifest.id, name: p.manifest.name, metadata };
    } catch {
      // try the next provider
    }
  }
  return null;
}

/** Tells the plugins that asked for `playback.events` what the player just did. */
export function emitPlaybackEvent(evt: PlaybackEvent) {
  for (const p of running.values()) {
    if (p.manifest.permissions.includes("playback.events")) void p.hook("onPlaybackEvent", evt).catch(() => undefined);
  }
}
