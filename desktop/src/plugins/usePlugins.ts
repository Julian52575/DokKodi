import { useCallback, useEffect, useRef, useState } from "react";
import {
  accept, deny, emitPlaybackEvent, installFile, isApproved, loadAll, notifySettingsChanged, pickAndInstall,
  pickCatalog, stopAll, uninstall, type CatalogEntry,
} from "./loader";
import { getServices } from "./services";
import { applyTheme } from "./theme";
import { saveSettings } from "./settings";
import type { Installed, Manifest, SettingValue } from "./types";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Plugin state of the app: what is installed, pending dialogs, errors to show. (What plugins draw lives in uiStore.) */
export function usePlugins() {
  const [installed, setInstalled] = useState<Installed[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState<Manifest | null>(null);
  const [editing, setEditing] = useState<Manifest | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [themeId, setThemeId] = useState<string | null>(() => localStorage.getItem("theme:active"));
  const seq = useRef(0);

  // the active theme is applied to the whole app, at runtime
  const activeTheme = installed.find((p) => p.manifest.type === "theme" && p.manifest.id === themeId)?.manifest.theme ?? null;
  useEffect(() => applyTheme(activeTheme), [activeTheme]);

  // the player's events are forwarded to the plugins that asked for them
  useEffect(() => getServices().player.subscribe(emitPlaybackEvent), []);

  const report = useCallback((msg: string) => setErrors((e) => [...e, msg]), []);
  const onCrash = useCallback((id: string, why: string) => report(`L'extension ${id} a été arrêtée : ${why}`), [report]);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const list = await loadAll(onCrash);
      if (mine !== seq.current) return; // a newer refresh is running: its result wins
      setInstalled(list);
    } catch (e) {
      report(`Impossible de charger les extensions : ${message(e)}`);
    }
  }, [onCrash, report]);

  useEffect(() => {
    void refresh();
    return () => stopAll();
  }, [refresh]);

  const run = useCallback(
    async (label: string, action: () => Promise<void>) => {
      try {
        await action();
      } catch (e) {
        report(`${label} : ${message(e)}`);
      }
    },
    [report],
  );

  return {
    installed, errors, pending, editing,
    clearErrors: () => setErrors([]),
    askApproval: (m: Manifest) => setPending(m),
    refuse: () => setPending(null),
    editSettings: (m: Manifest | null) => setEditing(m),

    catalog,
    activeTheme,
    themeId,
    selectTheme: (id: string | null) => {
      if (id) localStorage.setItem("theme:active", id);
      else localStorage.removeItem("theme:active");
      setThemeId(id);
    },
    closeCatalog: () => setCatalog(null),
    browseCatalog: () =>
      run("Catalogue illisible", async () => {
        const entries = await pickCatalog();
        if (entries) setCatalog(entries);
      }),
    installFromCatalog: (entry: CatalogEntry) =>
      run("Installation impossible", async () => {
        const m = await installFile(entry.path);
        await refresh();
        if (m.type !== "theme" && !isApproved(m)) setPending(m);
      }),
    install: () =>
      run("Installation impossible", async () => {
        const m = await pickAndInstall();
        if (!m) return;
        await refresh();
        if (m.type !== "theme" && !isApproved(m)) setPending(m); // new plugin, or an update that asks for more
      }),
    approve: () =>
      run("Activation impossible", async () => {
        if (!pending) return;
        accept(pending);
        setPending(null);
        await refresh();
      }),
    deactivate: (id: string) =>
      run("Désactivation impossible", async () => {
        deny(id);
        await refresh();
      }),
    remove: (id: string) =>
      run("Désinstallation impossible", async () => {
        if (id === themeId) {
          localStorage.removeItem("theme:active");
          setThemeId(null);
        }
        await uninstall(id);
        await refresh();
      }),
    saveSettings: (m: Manifest, values: Record<string, SettingValue>) =>
      run("Enregistrement impossible", async () => {
        saveSettings(m.id, values);
        setEditing(null);
        await notifySettingsChanged(m.id); // the plugin redraws itself, no restart
      }),
  };
}
