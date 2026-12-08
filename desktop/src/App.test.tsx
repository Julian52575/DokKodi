/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

import App from "./App";
import { accept, stopAll } from "./plugins/loader";
import type { Manifest } from "./plugins/types";
import { createMemoryLibrary, createMemoryPlayer, getServices, setServices } from "./plugins/services";
import { uiStore } from "./plugins/ui/uiStore";
import { FakeWorker, installFakeWorker, uninstallFakeWorker } from "./test-utils/fakeWorker";
import { makeManifest } from "./test-utils/manifest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));


type OnDisk = { manifest: Manifest; code: string };
let disk: OnDisk[] = [];
let nextInstall: OnDisk | null = null; // what "install_plugin" will put on the disk
let catalogData: unknown[] = []; // what "list_catalog" returns

// The real plugins of the repository (plugins/<name>/manifest.json + main.js)
const pluginsDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../plugins");
const fromRepo = (name: string): OnDisk => ({
  manifest: JSON.parse(readFileSync(resolve(pluginsDir, name, "manifest.json"), "utf8")) as Manifest,
  code: existsSync(resolve(pluginsDir, name, "main.js")) ? readFileSync(resolve(pluginsDir, name, "main.js"), "utf8") : "", // a theme has no code
});
const meteo = fromRepo("meteo");

/** A tiny plugin that shows `text` (a JS expression) in home.main. */
const simple = (over: Partial<Manifest>, text: string): OnDisk => ({
  manifest: makeManifest({ permissions: ["ui"], slots: ["home.main"], ...over }),
  code: `epikodi.ui.set("home.main", { type: "text", text: ${text} })`,
});

const json = (body: unknown) =>
  ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(body) }) as unknown as Response;
const weather = (temp: number) => async (url: unknown) =>
  String(url).includes("geocoding")
    ? json({ results: [{ name: "Paris", latitude: 48.85, longitude: 2.35 }] })
    : json({ current: { temperature_2m: temp, weather_code: 3 } });

beforeEach(() => {
  localStorage.clear();
  uiStore.reset();
  setServices({ library: createMemoryLibrary(), player: createMemoryPlayer() });
  localStorage.removeItem("theme:active");
  installFakeWorker();
  disk = [];
  catalogData = [];
  nextInstall = null;
  vi.mocked(open).mockReset().mockImplementation(async (opts) => ((opts as { directory?: boolean } | undefined)?.directory ? "/cat" : "/tmp/x.epkg"));
  vi.mocked(tauriFetch).mockReset().mockImplementation(weather(12.4));
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args) => {
    if (cmd === "list_plugins") return disk;
    if (cmd === "install_plugin") {
      if (!nextInstall) throw "zip invalide";
      disk = [...disk.filter((p) => p.manifest.id !== nextInstall!.manifest.id), nextInstall];
      return nextInstall.manifest;
    }
    if (cmd === "list_catalog") return catalogData;
    if (cmd === "uninstall_plugin") {
      disk = disk.filter((p) => p.manifest.id !== (args as { id: string }).id);
      return;
    }
    throw new Error(`unexpected command ${String(cmd)}`);
  });
});
afterEach(() => {
  stopAll();
  vi.useRealTimers();
  uninstallFakeWorker();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.homeLayout;
});

describe("empty state", () => {
  it("says there is no extension", async () => {
    render(<App />);
    expect(await screen.findByText("Aucune extension installée.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "DokKodi", level: 1 })).toBeInTheDocument();
  });

  it("reports a disk error instead of crashing", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("disque illisible"));
    render(<App />);
    expect(await screen.findByText(/Impossible de charger les extensions : disque illisible/)).toBeInTheDocument();
  });
});

describe("plugins draw where they asked to", () => {
  it("the weather plugin puts an icon top-left and a card on the home screen", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    render(<App />);

    const card = await screen.findByText("Paris : 12 °C");
    expect(within(screen.getByRole("main")).getByText("Paris : 12 °C")).toBe(card);
    const header = within(screen.getByRole("banner"));
    expect(header.getByText("12 °C")).toBeInTheDocument();
    expect(header.getByRole("img", { name: "Couvert" })).toBeInTheDocument(); // the labelled icon
    expect(within(screen.getByRole("main")).getByText("Données Open-Meteo")).toBeInTheDocument();
    expect(vi.mocked(tauriFetch).mock.calls.map(([u]) => new URL(String(u)).hostname)).toEqual([
      "geocoding-api.open-meteo.com",
      "api.open-meteo.com",
    ]);
  });

  it("a pressed button reaches the plugin, which redraws", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");

    vi.mocked(tauriFetch).mockImplementation(weather(20));
    await user.click(screen.getByRole("button", { name: "Actualiser" }));

    expect(await screen.findByText("Paris : 20 °C")).toBeInTheDocument();
  });

  it("changing the plugin settings redraws it without a restart", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");

    await user.click(screen.getByRole("button", { name: "Réglages" }));
    const city = await screen.findByLabelText("Ville");
    await user.clear(city);
    await user.type(city, "Lyon");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await vi.waitFor(() => {
      const urls = vi.mocked(tauriFetch).mock.calls.map(([u]) => String(u));
      expect(urls.some((u) => u.includes("name=Lyon"))).toBe(true);
    });
    expect(FakeWorker.alive).toHaveLength(1);
  });

  it("the weather plugin falls back to its cache when offline", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    localStorage.setItem("plugin:fr.monequipe.meteo:data:last", JSON.stringify({ place: "Paris", temp: 9, code: 61 }));
    vi.mocked(tauriFetch).mockRejectedValue(new Error("offline"));
    render(<App />);

    expect(await screen.findByText("Paris : 9 °C")).toBeInTheDocument();
    expect(screen.getByText("Hors connexion : dernières données connues")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByRole("img", { name: "Pluie" })).toBeInTheDocument();
  });

  it("the weather plugin shows nothing, and no error, when offline for the first time", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    vi.mocked(tauriFetch).mockRejectedValue(new Error("offline"));
    render(<App />);
    await screen.findByText("Active");
    await vi.waitFor(() => expect(tauriFetch).toHaveBeenCalled());
    expect(screen.queryByText(/°C/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a été arrêtée/)).not.toBeInTheDocument();
  });

  it("the weather plugin says when the city is unknown", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    vi.mocked(tauriFetch).mockResolvedValue(json({}));
    render(<App />);
    expect(await screen.findByText("Ville introuvable : Paris")).toBeInTheDocument();
  });

  it("the clock plugin updates one node of its header slot", async () => {
    const clock = fromRepo("horloge");
    disk = [clock];
    accept(clock.manifest);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-06T10:00:00"));
    render(<App />);

    const header = () => within(screen.getByRole("banner"));
    expect(await header().findByText("10:00")).toBeInTheDocument();
    expect(header().getByRole("group", { name: "Heure" })).toBeInTheDocument();

    vi.setSystemTime(new Date("2026-12-06T10:05:00"));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await header().findByText("10:05")).toBeInTheDocument();
  });

  it("two plugins share the page without disturbing each other", async () => {
    const clock = fromRepo("horloge");
    disk = [meteo, clock];
    accept(meteo.manifest);
    accept(clock.manifest);
    render(<App />);
    const header = within(screen.getByRole("banner"));
    expect(await header.findByText("12 °C")).toBeInTheDocument();
    expect(await header.findByRole("group", { name: "Heure" })).toBeInTheDocument();
  });

  it("renders every kind of component with the right accessibility", async () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const showcase: OnDisk = {
      manifest: makeManifest({ id: "show.case", permissions: ["ui"], slots: ["home.main"] }),
      code: `epikodi.ui.set("home.main", { type: "stack", label: "Groupe", direction: "row", align: "center", justify: "between", wrap: true, children: [
        { type: "icon", name: "sun", label: "Soleil" },
        { type: "icon", name: "moon" },
        { type: "image", src: "${png}", alt: "logo", width: 32 },
        { type: "progress", value: 0.5, label: "Charge" },
        { type: "button", label: "Lire", action: "play", icon: "play" },
        { type: "text", text: "Danger", tone: "danger", size: "sm" },
      ] })`,
    };
    disk = [showcase];
    accept(showcase.manifest);
    render(<App />);
  localStorage.clear();
  uiStore.reset();
  setServices({ library: createMemoryLibrary(), player: createMemoryPlayer() });
  localStorage.removeItem("theme:active");
  installFakeWorker();
  disk = [];
  catalogData = [];
  nextInstall = null;
  vi.mocked(open).mockReset().mockImplementation(async (opts) => ((opts as { directory?: boolean } | undefined)?.directory ? "/cat" : "/tmp/x.epkg"));
  vi.mocked(tauriFetch).mockReset().mockImplementation(weather(12.4));
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args) => {
    if (cmd === "list_plugins") return disk;
    if (cmd === "install_plugin") {
      if (!nextInstall) throw "zip invalide";
      disk = [...disk.filter((p) => p.manifest.id !== nextInstall!.manifest.id), nextInstall];
      return nextInstall.manifest;
    }
    if (cmd === "list_catalog") return catalogData;
    if (cmd === "uninstall_plugin") {
      disk = disk.filter((p) => p.manifest.id !== (args as { id: string }).id);
      return;
    }
    throw new Error(`unexpected command ${String(cmd)}`);
  });
});
afterEach(() => {
  stopAll();
  vi.useRealTimers();
  uninstallFakeWorker();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.homeLayout;
});

describe("empty state", () => {
  it("says there is no extension", async () => {
    render(<App />);
    expect(await screen.findByText("Aucune extension installée.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "DokKodi", level: 1 })).toBeInTheDocument();
  });

  it("reports a disk error instead of crashing", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("disque illisible"));
    render(<App />);
    expect(await screen.findByText(/Impossible de charger les extensions : disque illisible/)).toBeInTheDocument();
  });
});

describe("plugins draw where they asked to", () => {
  it("the weather plugin puts an icon top-left and a card on the home screen", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    render(<App />);

    const card = await screen.findByText("Paris : 12 °C");
    expect(within(screen.getByRole("main")).getByText("Paris : 12 °C")).toBe(card);
    const header = within(screen.getByRole("banner"));
    expect(header.getByText("12 °C")).toBeInTheDocument();
    expect(header.getByRole("img", { name: "Couvert" })).toBeInTheDocument(); // the labelled icon
    expect(within(screen.getByRole("main")).getByText("Données Open-Meteo")).toBeInTheDocument();
    expect(vi.mocked(tauriFetch).mock.calls.map(([u]) => new URL(String(u)).hostname)).toEqual([
      "geocoding-api.open-meteo.com",
      "api.open-meteo.com",
    ]);
  });

  it("a pressed button reaches the plugin, which redraws", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");

    vi.mocked(tauriFetch).mockImplementation(weather(20));
    await user.click(screen.getByRole("button", { name: "Actualiser" }));

    expect(await screen.findByText("Paris : 20 °C")).toBeInTheDocument();
  });

  it("changing the plugin settings redraws it without a restart", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");

    await user.click(screen.getByRole("button", { name: "Réglages" }));
    const city = await screen.findByLabelText("Ville");
    await user.clear(city);
    await user.type(city, "Lyon");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await vi.waitFor(() => {
      const urls = vi.mocked(tauriFetch).mock.calls.map(([u]) => String(u));
      expect(urls.some((u) => u.includes("name=Lyon"))).toBe(true);
    });
    expect(FakeWorker.alive).toHaveLength(1);
  });

  it("the weather plugin falls back to its cache when offline", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    localStorage.setItem("plugin:fr.monequipe.meteo:data:last", JSON.stringify({ place: "Paris", temp: 9, code: 61 }));
    vi.mocked(tauriFetch).mockRejectedValue(new Error("offline"));
    render(<App />);

    expect(await screen.findByText("Paris : 9 °C")).toBeInTheDocument();
    expect(screen.getByText("Hors connexion : dernières données connues")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByRole("img", { name: "Pluie" })).toBeInTheDocument();
  });

  it("the weather plugin shows nothing, and no error, when offline for the first time", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    vi.mocked(tauriFetch).mockRejectedValue(new Error("offline"));
    render(<App />);
    await screen.findByText("Active");
    await vi.waitFor(() => expect(tauriFetch).toHaveBeenCalled());
    expect(screen.queryByText(/°C/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a été arrêtée/)).not.toBeInTheDocument();
  });

  it("the weather plugin says when the city is unknown", async () => {
    disk = [meteo];
    accept(meteo.manifest);
    vi.mocked(tauriFetch).mockResolvedValue(json({}));
    render(<App />);
    expect(await screen.findByText("Ville introuvable : Paris")).toBeInTheDocument();
  });

  it("the clock plugin updates one node of its header slot", async () => {
    const clock = fromRepo("horloge");
    disk = [clock];
    accept(clock.manifest);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-06T10:00:00"));
    render(<App />);

    const header = () => within(screen.getByRole("banner"));
    expect(await header().findByText("10:00")).toBeInTheDocument();
    expect(header().getByRole("group", { name: "Heure" })).toBeInTheDocument();

    vi.setSystemTime(new Date("2026-12-06T10:05:00"));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await header().findByText("10:05")).toBeInTheDocument();
  });

  it("two plugins share the page without disturbing each other", async () => {
    const clock = fromRepo("horloge");
    disk = [meteo, clock];
    accept(meteo.manifest);
    accept(clock.manifest);
    render(<App />);
    const header = within(screen.getByRole("banner"));
    expect(await header.findByText("12 °C")).toBeInTheDocument();
    expect(await header.findByRole("group", { name: "Heure" })).toBeInTheDocument();
  });

  it("renders every kind of component with the right accessibility", async () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const showcase: OnDisk = {
      manifest: makeManifest({ id: "show.case", permissions: ["ui"], slots: ["home.main"] }),
      code: `epikodi.ui.set("home.main", { type: "stack", label: "Groupe", direction: "row", align: "center", justify: "between", wrap: true, children: [
        { type: "icon", name: "sun", label: "Soleil" },
        { type: "icon", name: "moon" },
        { type: "image", src: "${png}", alt: "logo", width: 32 },
        { type: "progress", value: 0.5, label: "Charge" },
        { type: "button", label: "Lire", action: "play", icon: "play" },
        { type: "text", text: "Danger", tone: "danger", size: "sm" },
      ] })`,
    };
    disk = [showcase];
    accept(showcase.manifest);
    render(<App />);

    const group = await screen.findByRole("group", { name: "Groupe" });
    expect(within(group).getByRole("img", { name: "Soleil" })).toBeInTheDocument();
    expect(within(group).getAllByRole("img")).toHaveLength(2); // sun + png; the unlabelled moon is decoration
    expect(within(group).getByAltText("logo")).toHaveAttribute("src", png);
    expect(within(group).getByRole("progressbar", { name: "Charge" })).toHaveAttribute("aria-valuenow", "50");
    expect(within(group).getByRole("button", { name: "Lire" })).toBeInTheDocument();
  });

  it("a button press runs the plugin's onAction", async () => {
    const counter: OnDisk = {
      manifest: makeManifest({ id: "count.er", permissions: ["ui"], slots: ["home.main"] }),
      code: `let n = 0;
        const draw = () => epikodi.ui.set("home.main", { type: "stack", children: [
          { type: "text", text: "Compteur: " + n }, { type: "button", label: "Ajouter", action: "inc" } ] });
        epikodi.register({ onAction: (a) => { if (a === "inc") { n++; draw(); } } });
        draw();`,
    };
    disk = [counter];
    accept(counter.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Compteur: 0");
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(await screen.findByText("Compteur: 2")).toBeInTheDocument();
  });
});

describe("hostile plugins", () => {
  it("cannot draw outside its slots, inject HTML or load remote images", async () => {
    const evil = fromRepo("test-evil-ui");
    disk = [evil];
    accept(evil.manifest);
    render(<App />);

    await screen.findByText("Refused", { exact: false }).catch(() => undefined);
    const card = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-plugin="test.evil-ui"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(card).getByText("Test: hostile UI")).toBeInTheDocument();
    expect(screen.getByText("Other slot refused: zone non autorisée : header.right")).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(1)> is shown as plain text")).toBeInTheDocument();
    expect(screen.queryByText("HIJACKED HEADER")).not.toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("cannot reach a host that is not in its manifest", async () => {
    const evil = fromRepo("test-evil-net");
    disk = [evil];
    accept(evil.manifest);
    render(<App />);
    const group = await screen.findByRole("group", { name: "Groupe" });
    expect(within(group).getByRole("img", { name: "Soleil" })).toBeInTheDocument();
    expect(within(group).getAllByRole("img")).toHaveLength(2); // sun + png; the unlabelled moon is decoration
    expect(within(group).getByAltText("logo")).toHaveAttribute("src", png);
    expect(within(group).getByRole("progressbar", { name: "Charge" })).toHaveAttribute("aria-valuenow", "50");
    expect(within(group).getByRole("button", { name: "Lire" })).toBeInTheDocument();
  });

  it("a button press runs the plugin's onAction", async () => {
    const counter: OnDisk = {
      manifest: makeManifest({ id: "count.er", permissions: ["ui"], slots: ["home.main"] }),
      code: `let n = 0;
        const draw = () => epikodi.ui.set("home.main", { type: "stack", children: [
          { type: "text", text: "Compteur: " + n }, { type: "button", label: "Ajouter", action: "inc" } ] });
        epikodi.register({ onAction: (a) => { if (a === "inc") { n++; draw(); } } });
        draw();`,
    };
    disk = [counter];
    accept(counter.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Compteur: 0");
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(await screen.findByText("Compteur: 2")).toBeInTheDocument();
  });
});

describe("hostile plugins", () => {
  it("cannot draw outside its slots, inject HTML or load remote images", async () => {
    const evil = fromRepo("test-evil-ui");
    disk = [evil];
    accept(evil.manifest);
    render(<App />);

    await screen.findByText("Refused", { exact: false }).catch(() => undefined);
    const card = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-plugin="test.evil-ui"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(card).getByText("Test: hostile UI")).toBeInTheDocument();
    expect(screen.getByText("Other slot refused: zone non autorisée : header.right")).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(1)> is shown as plain text")).toBeInTheDocument();
    expect(screen.queryByText("HIJACKED HEADER")).not.toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("cannot reach a host that is not in its manifest", async () => {
    const evil = fromRepo("test-evil-net");
    disk = [evil];
    accept(evil.manifest);
    render(<App />);

    expect(await screen.findByText("Refused as expected: hôte non autorisé : evil.example.com")).toBeInTheDocument();
    expect(tauriFetch).not.toHaveBeenCalled();
  });

  it("is reported, and its UI removed, when it crashes; the others keep running", async () => {
    const good = simple({ id: "good.one", name: "Good" }, `"Still here"`);
    const bad = simple({ id: "bad.one", name: "Bad" }, `"Doomed"`);
    disk = [bad, good];
    accept(bad.manifest);
    accept(good.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Doomed")).toBeInTheDocument();

    FakeWorker.instances[0].fail(); // bad.one comes first

    expect(await screen.findByText("L'extension bad.one a été arrêtée : erreur dans l'extension")).toBeInTheDocument();
    expect(screen.queryByText("Doomed")).not.toBeInTheDocument();
    expect(screen.getByText("Still here")).toBeInTheDocument();
    expect(screen.getByText("Arrêtée")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Masquer les messages" }));
    expect(screen.queryByText(/a été arrêtée/)).not.toBeInTheDocument();
  });

  it("is reported when its code throws at load time", async () => {
    const bad: OnDisk = { manifest: makeManifest({ id: "bad.one", permissions: [] }), code: `throw new Error("boom")` };
    disk = [bad];
    accept(bad.manifest);
    render(<App />);
    expect(await screen.findByText("L'extension bad.one a été arrêtée : erreur dans l'extension")).toBeInTheDocument();
  });

  it("is ignored when its manifest is broken", async () => {
    const good = simple({ id: "good.one", name: "Good" }, `"Fine"`);
    disk = [good, { manifest: { id: "broken" } as unknown as Manifest, code: "" }];
    accept(good.manifest);
    render(<App />);
    expect(await screen.findByText("Fine")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").some((li) => li.textContent?.includes("broken"))).toBe(false);
  });
});

describe("installing", () => {
  it("asks for permissions, then runs the plugin once accepted", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Aucune extension installée.");

    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));

    const dialog = await screen.findByRole("dialog", { name: /Météo.*demande l'autorisation/ });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByText(/uniquement : geocoding-api.open-meteo.com, api.open-meteo.com/)).toBeInTheDocument();
    expect(within(dialog).getByText("Afficher du contenu dans : En-tête (gauche), Accueil (zone principale)")).toBeInTheDocument();
    expect(within(dialog).getByText("Enregistrer ses propres données")).toBeInTheDocument();
    expect(within(dialog).getByText("Lire ses réglages")).toBeInTheDocument();
    expect(within(dialog).getByText("Tout le reste lui sera refusé.")).toBeInTheDocument();
    expect(tauriFetch).not.toHaveBeenCalled(); // nothing runs before the user accepts
    expect(FakeWorker.alive).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));

    expect(await screen.findByText("Paris : 12 °C")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts with the safest choice focused and keeps the focus inside the dialog", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    const dialog = await screen.findByRole("dialog");
    const refuse = within(dialog).getByRole("button", { name: "Refuser" });
    const accept = within(dialog).getByRole("button", { name: "Accepter et activer" });

    expect(refuse).toHaveFocus();
    await user.tab();
    expect(accept).toHaveFocus();
    await user.tab();
    expect(refuse).toHaveFocus(); // wrapped around, did not leave the dialog
    await user.tab({ shift: true });
    expect(accept).toHaveFocus();
  });

  it("keeps the plugin disabled when the user refuses, and Escape also refuses", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));

    await user.click(await screen.findByRole("button", { name: "Refuser" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("À activer (permissions à accepter)")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0);
    expect(screen.queryByText(/°C/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Activer" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activer" })).toHaveFocus(); // focus restored
  });

  it("does nothing when the file picker is cancelled", async () => {
    vi.mocked(open).mockResolvedValue(null);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Aucune extension installée.")).toBeInTheDocument();
  });

  it("shows the reason when the package is rejected", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText("Installation impossible : zip invalide")).toBeInTheDocument();
  });

  it("asks again when an update requires more permissions", async () => {
    const v1 = simple({ id: "up.date", name: "Up", version: "1.0.0", permissions: ["ui", "storage"] }, `"v1"`);
    const v2 = simple({ id: "up.date", name: "Up", version: "2.0.0", permissions: ["ui", "storage", "settings"] }, `"v2"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = v2;
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("v1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Lire ses réglages")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0); // v2 does not run until the new permission is accepted
    expect(screen.queryByText("v1")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("v2")).toBeInTheDocument();
  });

  it("asks again when an update wants to draw in a new slot", async () => {
    const v1 = simple({ id: "up.date", version: "1.0.0" }, `"v1"`);
    const v2 = simple({ id: "up.date", version: "2.0.0", slots: ["home.main", "footer"] }, `"v2"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = v2;
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("v1");
    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText(/Pied de page/)).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0);
  });

  it("installs a same-permission update without asking again", async () => {
    const v1 = simple({ id: "up.date", version: "1.0.0" }, `"v1"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = simple({ id: "up.date", version: "1.1.0" }, `"v1.1"`);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("v1");
    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText("v1.1")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("runs a plugin that asks for no permission", async () => {
    nextInstall = { manifest: makeManifest({ id: "no.perm", name: "Sans permission", permissions: [] }), code: "epikodi.register({})" };
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Aucune permission particulière.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("Active")).toBeInTheDocument();
  });

  it("describes a network permission without any site", async () => {
    nextInstall = simple({ id: "net.none", permissions: ["network", "ui"] }, `"x"`);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText(/uniquement : aucun site/)).toBeInTheDocument();
  });
});

describe("managing", () => {
  it("disables then re-enables a plugin without restarting the app", async () => {
    const p = simple({ id: "a.a", name: "Alpha" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Hello")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Désactiver" }));
    expect(screen.queryByText("Hello")).not.toBeInTheDocument(); // its UI disappears with it
    expect(FakeWorker.alive).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Activer" }));
    await user.click(await screen.findByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("Hello")).toBeInTheDocument();
  });

  it("uninstalls a plugin", async () => {
    const p = simple({ id: "a.a", name: "Alpha" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Hello");

    await user.click(screen.getByRole("button", { name: "Désinstaller" }));
    expect(await screen.findByText("Aucune extension installée.")).toBeInTheDocument();
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("explains why an uninstall failed", async () => {
    const p = simple({ id: "a.a" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Hello");
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "uninstall_plugin") throw "permission denied";
      return disk;
    });
    await user.click(screen.getByRole("button", { name: "Désinstaller" }));
    expect(await screen.findByText("Désinstallation impossible : permission denied")).toBeInTheDocument();
  });
});

describe("settings dialog", () => {
  const configurable = (): OnDisk => ({
    manifest: makeManifest({
      id: "conf.ig",
      name: "Configurable",
      permissions: ["settings", "ui"],
      slots: ["home.main"],
      settings: [
        { key: "city", label: "Ville", type: "text", default: "Paris" },
        { key: "days", label: "Jours", type: "number", default: 3 },
        { key: "metric", label: "Métrique", type: "boolean", default: false },
      ],
    }),
    code: `async function draw() {
        const s = await epikodi.settings.get();
        epikodi.ui.set("home.main", { type: "text", text: s.city + "/" + s.days + "/" + s.metric });
      }
      epikodi.register({ onSettingsChanged: draw });
      draw();`,
  });

  it("edits text, number and boolean settings and the plugin redraws", async () => {
    const p = configurable();
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Paris/3/false")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Réglages" }));
    const dialog = await screen.findByRole("dialog", { name: "Réglages de « Configurable »" });
    const city = within(dialog).getByLabelText("Ville");
    await user.clear(city);
    await user.type(city, "Lyon");
    const days = within(dialog).getByLabelText("Jours");
    await user.clear(days);
    await user.type(days, "5");
    await user.click(within(dialog).getByLabelText("Métrique"));
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText("Lyon/5/true")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(1); // no restart needed
  });

  it("closes without saving", async () => {
    const p = configurable();
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris/3/false");
    await user.click(screen.getByRole("button", { name: "Réglages" }));
    await user.type(await screen.findByLabelText("Ville"), "X");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Paris/3/false")).toBeInTheDocument();
  });

  it("has no settings button for a plugin without settings", async () => {
    const p = simple({ id: "a.a" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    render(<App />);
    await screen.findByText("Hello");
    expect(screen.queryByRole("button", { name: "Réglages" })).not.toBeInTheDocument();
  });
});

describe("arrow-key navigation and inputs drawn by a plugin", () => {
  const picker: OnDisk = {
    manifest: makeManifest({ id: "pick.er", permissions: ["ui"], slots: ["home.main"] }),
    code: `let msg = "rien";
      const draw = () => epikodi.ui.set("home.main", { type: "stack", children: [
        { type: "input", id: "q", label: "Recherche", action: "search", placeholder: "Titre" },
        { type: "list", label: "Choix", columns: 2, items: [
          { title: "A", action: "pick", value: "a" }, { title: "B", subtitle: "second", action: "pick", value: "b" }, { title: "C", action: "pick", value: "c" } ] },
        { type: "text", text: msg } ] });
      epikodi.register({ onAction: (a, v) => { msg = a + ":" + v; draw(); } });
      draw();`,
  };

  it("moves between items with the arrows, with a single tab stop", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));

    await user.tab();
    const [a, b, c] = ["A", "B", "C"].map((n) => screen.getByRole("button", { name: new RegExp(`^${n}`) }));
    expect(a).toHaveFocus();
    expect([a, b, c].map((x) => x.tabIndex)).toEqual([0, -1, -1]);

    await user.keyboard("{ArrowRight}");
    expect(b).toHaveFocus();
    expect([a, b, c].map((x) => x.tabIndex)).toEqual([-1, 0, -1]); // the tab stop follows the focus
    await user.keyboard("{ArrowDown}"); // 2 columns: nothing under B
    expect(b).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowDown}");
    expect(c).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(a).toHaveFocus();
    await user.keyboard("{End}");
    expect(c).toHaveFocus();
    await user.keyboard("{Home}");
    expect(a).toHaveFocus();
    await user.keyboard("{ArrowLeft}"); // before the first one: stays
    expect(a).toHaveFocus();
  });

  it("activates the focused item with Enter and sends its value to the plugin", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));
    await user.tab();
    await user.keyboard("{ArrowRight}{Enter}");
    expect(await screen.findByText("pick:b")).toBeInTheDocument();
  });

  it("ignores other keys inside the list", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));
    await user.tab();
    await user.keyboard("x");
    expect(screen.getByRole("button", { name: /^A/ })).toHaveFocus();
  });

  it("sends the text of an input on Enter", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText("Recherche"), "Sintel{Enter}");
    expect(await screen.findByText("search:Sintel")).toBeInTheDocument();
  });
});

describe("themes", () => {
  const dark = { ...fromRepo("theme-salon-sombre"), code: "" };
  const light = { ...fromRepo("theme-clair-contraste"), code: "" };
  const root = document.documentElement;

  it("are listed, and switching is immediate (colors, font, scale)", async () => {
    disk = [dark, light];
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Salon sombre")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0); // a theme runs no code
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // and asks no permission

    const row = (name: string) => screen.getByText(name).closest("li")!;
    await user.click(within(row("Salon sombre")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("#0b1220");
    expect(root.style.getPropertyValue("font-size")).toBe("125%");
    expect(within(row("Salon sombre")).getByRole("button", { name: "Utilisé" })).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("theme:active")).toBe("fr.monequipe.theme-salon-sombre");

    await user.click(within(row("Clair contrasté")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("#ffffff");
    expect(root.style.getPropertyValue("font-family")).toContain("Georgia");

    await user.click(within(row("Thème par défaut")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(localStorage.getItem("theme:active")).toBeNull();
  });

  it("explain how to get themes when none is installed", async () => {
    render(<App />);
    expect(await screen.findByText(/Aucun autre thème installé/)).toBeInTheDocument();
    expect(screen.getByText("Thème par défaut")).toBeInTheDocument();
  });

  it("change the layout of the home screen", async () => {
    disk = [dark, light, meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");
    const home = () => document.querySelector('[data-slot-name="home.main"]')!;
    expect(home().className).toContain("sm:grid-cols-2");

    await user.click(within(screen.getByText("Salon sombre").closest("li")!).getByRole("button", { name: "Utiliser" }));
    expect(home().className).not.toContain("sm:grid-cols-2"); // "list": one column
    await user.click(within(screen.getByText("Clair contrasté").closest("li")!).getByRole("button", { name: "Utiliser" }));
    expect(home().className).toContain("lg:grid-cols-3"); // "wide"
  });

  it("the chosen theme is applied at startup", async () => {
    disk = [dark];
    localStorage.setItem("theme:active", dark.manifest.id);
    render(<App />);
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe("#0b1220"));
  });

  it("go back to the default look when the active theme is uninstalled", async () => {
    disk = [dark];
    localStorage.setItem("theme:active", dark.manifest.id);
    const user = userEvent.setup();
    render(<App />);
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe("#0b1220"));

    await user.click(within(screen.getByText("Salon sombre").closest("li")!).getByRole("button", { name: "Désinstaller" }));
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe(""));
    expect(localStorage.getItem("theme:active")).toBeNull();
  });
});

describe("local catalog", () => {
  const entry = (m: Manifest, path = `/cat/${m.id}.epkg`) => ({ path, manifest: m });

  it("lists the packages of a folder and installs one, asking for permissions", async () => {
    catalogData = [entry(meteo.manifest), { path: "/cat/bad.epkg", manifest: { id: "x" } }];
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));

    const catalog = await screen.findByRole("region", { name: "Catalogue" });
    expect(within(catalog).getByText("Catalogue (1)")).toBeInTheDocument(); // the invalid package is not offered
    expect(within(catalog).getByText(/Widget/)).toBeInTheDocument();

    await user.click(within(catalog).getByRole("button", { name: "Installer Météo" }));
    expect(await screen.findByRole("dialog", { name: /Météo.*demande l'autorisation/ })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("install_plugin", { path: `/cat/${meteo.manifest.id}.epkg` });
  });

  it("says when a package is already installed, or can be updated", async () => {
    const installed = simple({ id: "a.a", name: "Alpha", version: "1.0.0" }, `"x"`);
    disk = [installed];
    accept(installed.manifest);
    catalogData = [
      entry(installed.manifest),
      entry({ ...installed.manifest, version: "2.0.0" }, "/cat/new.epkg"),
      entry(makeManifest({ id: "n.n", name: "Neuve" })),
    ];
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    const catalog = await screen.findByRole("region", { name: "Catalogue" });
    expect(within(catalog).getByRole("button", { name: "Installée Alpha" })).toBeDisabled();
    expect(within(catalog).getByRole("button", { name: "Mettre à jour Alpha" })).toBeEnabled();
    expect(within(catalog).getByRole("button", { name: "Installer Neuve" })).toBeEnabled();
  });

  it("installs a theme from the catalog without any dialog", async () => {
    const dark = { ...fromRepo("theme-salon-sombre"), code: "" };
    catalogData = [entry(dark.manifest)];
    nextInstall = dark;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(within(await screen.findByRole("region", { name: "Catalogue" })).getByText(/Thème/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Installer Salon sombre" }));
    expect(await screen.findByRole("button", { name: "Installée Salon sombre" })).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says when the folder holds nothing, can be closed, and does nothing when cancelled", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(await screen.findByText("Aucune extension (.epkg) dans ce dossier.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fermer le catalogue" }));
    expect(screen.queryByRole("region", { name: "Catalogue" })).not.toBeInTheDocument();

    vi.mocked(open).mockResolvedValue(null);
    await user.click(screen.getByRole("button", { name: "Parcourir un catalogue…" }));
    expect(screen.queryByRole("region", { name: "Catalogue" })).not.toBeInTheDocument();
  });

  it("explains an unreadable catalog", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "list_catalog") throw "dossier illisible";
      return disk;
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(await screen.findByText("Catalogue illisible : dossier illisible")).toBeInTheDocument();
  });
});

describe("the three plugin types working together", () => {
  const archive = fromRepo("source-archive");
  const wiki = fromRepo("metadata-wikipedia");
  const veille = fromRepo("veille");

  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    ({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(headers),
      text: async () => JSON.stringify(body),
      arrayBuffer: async () => new TextEncoder().encode("PNG").buffer,
    }) as unknown as Response;

  function web(over: { search?: () => Response } = {}) {
    vi.mocked(tauriFetch).mockImplementation(async (input) => {
      const url = decodeURIComponent(String(input));
      if (url.includes("advancedsearch")) {
        return (
          over.search?.() ??
          reply({
            response: {
              docs: [
                { identifier: "sintel", title: "Sintel", year: "2010", licenseurl: "http://creativecommons.org/licenses/by/3.0/" },
                { identifier: "nolicense", title: "Sans licence", licenseurl: "" },
              ],
            },
          })
        );
      }
      if (url.includes("/metadata/sintel")) return reply({ files: [{ name: "notes.txt" }, { name: "Sintel 720p.mp4" }] });
      if (url.includes("summary/Sintel_(film,_2010)")) return reply({}, 404);
      if (url.includes("summary/Sintel_(film)")) {
        return reply({ type: "standard", title: "Sintel", extract: "Sintel est un court-métrage d'animation.", thumbnail: { source: "https://upload.wikimedia.org/s.png" } });
      }
      if (url.includes("upload.wikimedia.org")) return reply({}, 200, { "content-type": "image/png" });
      return reply({}, 404);
    });
  }

  async function setup(plugins: OnDisk[]) {
    disk = plugins;
    plugins.forEach((p) => accept(p.manifest));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-06T10:00:00"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);
    return user;
  }

  it("search, details from a metadata plugin, play, then the sleep timer pauses the player", async () => {
    web();
    const user = await setup([archive, wiki, veille]);

    // 1. a SOURCE plugin answers the search; contents without a license are never offered
    await user.type(await screen.findByLabelText("Rechercher un film"), "Sintel");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    const results = await screen.findByRole("group", { name: "Résultats" });
    expect(within(results).getByText("2010 · CC BY 3.0")).toBeInTheDocument();
    expect(within(results).queryByText("Sans licence")).not.toBeInTheDocument();

    // 2. a METADATA plugin fills the details
    await user.click(within(results).getByRole("button", { name: /Sintel/ }));
    const details = await screen.findByRole("article", { name: "Détails de Sintel" });
    expect(await within(details).findByText("Sintel est un court-métrage d'animation.")).toBeInTheDocument();
    expect(within(details).getByText(/Wikipédia, CC BY-SA/)).toBeInTheDocument();
    expect(within(details).getByAltText("Affiche de Sintel")).toHaveAttribute("src", expect.stringMatching(/^data:image\/png;base64,/));
    expect(within(details).getByText(/Licence : CC BY 3.0/)).toBeInTheDocument();

    // 3. playing sends events to the plugin that listens (the sleep timer)
    await user.click(within(details).getByRole("button", { name: "Lire" }));
    const playing = await screen.findByRole("region", { name: "Lecture en cours" });
    expect(within(playing).getByText(/En lecture/)).toBeInTheDocument();
    expect(getServices().player.state().url).toBe("https://archive.org/download/sintel/Sintel%20720p.mp4");
    const footer = () => within(document.querySelector('[data-slot-name="footer"]') as HTMLElement);
    expect(await footer().findByText("En lecture : Sintel")).toBeInTheDocument();

    // 4. the same plugin controls the player: after 15 minutes it pauses
    await user.click(footer().getByRole("button", { name: "15 min" }));
    expect(await footer().findByText("Pause dans 15 min")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15 * 60_000 + 10_000);
    });
    expect(getServices().player.state().status).toBe("paused");
    expect(await within(screen.getByRole("region", { name: "Lecture en cours" })).findByText(/En pause/)).toBeInTheDocument();
  });

  it("cancelling the timer, and stopping the playback, clear the timer", async () => {
    web();
    const user = await setup([veille]);
    await screen.findByRole("group", { name: "Minuteur de veille" }); // the plugin has drawn
    const footer = () => within(document.querySelector('[data-slot-name="footer"]') as HTMLElement);
    await user.click(await footer().findByRole("button", { name: "30 min" }));
    await user.click(await footer().findByRole("button", { name: "Annuler" }));
    expect(await footer().findByText("Minuteur de veille", { selector: "span" })).toBeInTheDocument();

    await act(async () => getServices().player.play({ title: "Film", url: "https://archive.org/x.mp4" }));
    await user.click(await footer().findByRole("button", { name: "15 min" }));
    await act(async () => getServices().player.stop());
    expect(await footer().findByRole("button", { name: "15 min" })).toBeInTheDocument(); // timer gone
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20 * 60_000);
    });
    expect(getServices().player.state().status).toBe("stopped");
  });

  it("the player buttons pause, resume and stop", async () => {
    web();
    const user = await setup([]);
    await act(async () => getServices().player.play({ title: "Film", url: "https://archive.org/x.mp4" }));
    const region = await screen.findByRole("region", { name: "Lecture en cours" });
    await user.click(within(region).getByRole("button", { name: "Pause" }));
    expect(await within(region).findByText(/En pause/)).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "Reprendre" }));
    expect(await within(region).findByText(/En lecture/)).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "Arrêter" }));
    expect(screen.queryByRole("region", { name: "Lecture en cours" })).not.toBeInTheDocument();
  });

  it("without a source plugin, says how to get one", async () => {
    await setup([]);
    expect(await screen.findByText(/Aucune source active/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Rechercher un film")).not.toBeInTheDocument();
  });

  it("says when a source is down or finds nothing", async () => {
    web({ search: () => reply({}, 500) });
    const user = await setup([archive]);
    await user.type(await screen.findByLabelText("Rechercher un film"), "x");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    expect(await screen.findByText(/Source « Internet Archive \(films libres\) » indisponible : HTTP 500/)).toBeInTheDocument();

    web({ search: () => reply({ response: { docs: [] } }) });
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    expect(await screen.findByText("Aucun résultat.")).toBeInTheDocument();
  });

  it("works without a metadata plugin, and builds a library you can play from", async () => {
    web();
    const user = await setup([archive]);
    await user.type(await screen.findByLabelText("Rechercher un film"), "Sintel");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    await user.click(await screen.findByRole("button", { name: /Sintel/ }));
    expect(await screen.findByText("Pas d'informations complémentaires.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ajouter à la médiathèque" }));
    const lib = await screen.findByRole("group", { name: "Médiathèque" });
    expect(screen.getByText("Ma médiathèque (1)")).toBeInTheDocument();

    await user.click(within(lib).getByRole("button", { name: /Sintel/ }));
    expect(getServices().player.state().title).toBe("Sintel");
  });
    expect(await screen.findByText("Refused as expected: hôte non autorisé : evil.example.com")).toBeInTheDocument();
    expect(tauriFetch).not.toHaveBeenCalled();
  });

  it("is reported, and its UI removed, when it crashes; the others keep running", async () => {
    const good = simple({ id: "good.one", name: "Good" }, `"Still here"`);
    const bad = simple({ id: "bad.one", name: "Bad" }, `"Doomed"`);
    disk = [bad, good];
    accept(bad.manifest);
    accept(good.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Doomed")).toBeInTheDocument();

    FakeWorker.instances[0].fail(); // bad.one comes first

    expect(await screen.findByText("L'extension bad.one a été arrêtée : erreur dans l'extension")).toBeInTheDocument();
    expect(screen.queryByText("Doomed")).not.toBeInTheDocument();
    expect(screen.getByText("Still here")).toBeInTheDocument();
    expect(screen.getByText("Arrêtée")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Masquer les messages" }));
    expect(screen.queryByText(/a été arrêtée/)).not.toBeInTheDocument();
  });

  it("is reported when its code throws at load time", async () => {
    const bad: OnDisk = { manifest: makeManifest({ id: "bad.one", permissions: [] }), code: `throw new Error("boom")` };
    disk = [bad];
    accept(bad.manifest);
    render(<App />);
    expect(await screen.findByText("L'extension bad.one a été arrêtée : erreur dans l'extension")).toBeInTheDocument();
  });

  it("is ignored when its manifest is broken", async () => {
    const good = simple({ id: "good.one", name: "Good" }, `"Fine"`);
    disk = [good, { manifest: { id: "broken" } as unknown as Manifest, code: "" }];
    accept(good.manifest);
    render(<App />);
    expect(await screen.findByText("Fine")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").some((li) => li.textContent?.includes("broken"))).toBe(false);
  });
});

describe("installing", () => {
  it("asks for permissions, then runs the plugin once accepted", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Aucune extension installée.");

    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));

    const dialog = await screen.findByRole("dialog", { name: /Météo.*demande l'autorisation/ });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByText(/uniquement : geocoding-api.open-meteo.com, api.open-meteo.com/)).toBeInTheDocument();
    expect(within(dialog).getByText("Afficher du contenu dans : En-tête (gauche), Accueil (zone principale)")).toBeInTheDocument();
    expect(within(dialog).getByText("Enregistrer ses propres données")).toBeInTheDocument();
    expect(within(dialog).getByText("Lire ses réglages")).toBeInTheDocument();
    expect(within(dialog).getByText("Tout le reste lui sera refusé.")).toBeInTheDocument();
    expect(tauriFetch).not.toHaveBeenCalled(); // nothing runs before the user accepts
    expect(FakeWorker.alive).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));

    expect(await screen.findByText("Paris : 12 °C")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts with the safest choice focused and keeps the focus inside the dialog", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    const dialog = await screen.findByRole("dialog");
    const refuse = within(dialog).getByRole("button", { name: "Refuser" });
    const accept = within(dialog).getByRole("button", { name: "Accepter et activer" });

    expect(refuse).toHaveFocus();
    await user.tab();
    expect(accept).toHaveFocus();
    await user.tab();
    expect(refuse).toHaveFocus(); // wrapped around, did not leave the dialog
    await user.tab({ shift: true });
    expect(accept).toHaveFocus();
  });

  it("keeps the plugin disabled when the user refuses, and Escape also refuses", async () => {
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));

    await user.click(await screen.findByRole("button", { name: "Refuser" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("À activer (permissions à accepter)")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0);
    expect(screen.queryByText(/°C/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Activer" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activer" })).toHaveFocus(); // focus restored
  });

  it("does nothing when the file picker is cancelled", async () => {
    vi.mocked(open).mockResolvedValue(null);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Aucune extension installée.")).toBeInTheDocument();
  });

  it("shows the reason when the package is rejected", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText("Installation impossible : zip invalide")).toBeInTheDocument();
  });

  it("asks again when an update requires more permissions", async () => {
    const v1 = simple({ id: "up.date", name: "Up", version: "1.0.0", permissions: ["ui", "storage"] }, `"v1"`);
    const v2 = simple({ id: "up.date", name: "Up", version: "2.0.0", permissions: ["ui", "storage", "settings"] }, `"v2"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = v2;
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("v1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Lire ses réglages")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0); // v2 does not run until the new permission is accepted
    expect(screen.queryByText("v1")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("v2")).toBeInTheDocument();
  });

  it("asks again when an update wants to draw in a new slot", async () => {
    const v1 = simple({ id: "up.date", version: "1.0.0" }, `"v1"`);
    const v2 = simple({ id: "up.date", version: "2.0.0", slots: ["home.main", "footer"] }, `"v2"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = v2;
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("v1");
    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText(/Pied de page/)).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0);
  });

  it("installs a same-permission update without asking again", async () => {
    const v1 = simple({ id: "up.date", version: "1.0.0" }, `"v1"`);
    disk = [v1];
    accept(v1.manifest);
    nextInstall = simple({ id: "up.date", version: "1.1.0" }, `"v1.1"`);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("v1");
    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText("v1.1")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("runs a plugin that asks for no permission", async () => {
    nextInstall = { manifest: makeManifest({ id: "no.perm", name: "Sans permission", permissions: [] }), code: "epikodi.register({})" };
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Aucune permission particulière.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("Active")).toBeInTheDocument();
  });

  it("describes a network permission without any site", async () => {
    nextInstall = simple({ id: "net.none", permissions: ["network", "ui"] }, `"x"`);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Installer une extension…" }));
    expect(await screen.findByText(/uniquement : aucun site/)).toBeInTheDocument();
  });
});

describe("managing", () => {
  it("disables then re-enables a plugin without restarting the app", async () => {
    const p = simple({ id: "a.a", name: "Alpha" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Hello")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Désactiver" }));
    expect(screen.queryByText("Hello")).not.toBeInTheDocument(); // its UI disappears with it
    expect(FakeWorker.alive).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Activer" }));
    await user.click(await screen.findByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("Hello")).toBeInTheDocument();
  });

  it("uninstalls a plugin", async () => {
    const p = simple({ id: "a.a", name: "Alpha" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Hello");

    await user.click(screen.getByRole("button", { name: "Désinstaller" }));
    expect(await screen.findByText("Aucune extension installée.")).toBeInTheDocument();
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("explains why an uninstall failed", async () => {
    const p = simple({ id: "a.a" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Hello");
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "uninstall_plugin") throw "permission denied";
      return disk;
    });
    await user.click(screen.getByRole("button", { name: "Désinstaller" }));
    expect(await screen.findByText("Désinstallation impossible : permission denied")).toBeInTheDocument();
  });
});

describe("changing one plugin does not reload the others", () => {
  const a = () => simple({ id: "a.a", name: "Alpha" }, `"Texte A"`);
  const b = () => simple({ id: "b.b", name: "Beta" }, `"Texte B"`);

  it("disabling a plugin leaves the other one running, and its UI untouched", async () => {
    disk = [a(), b()];
    accept(a().manifest);
    accept(b().manifest);
    const user = userEvent.setup();
    render(<App />);
    const beta = await screen.findByText("Texte B");
    await screen.findByText("Texte A");
    expect(FakeWorker.instances).toHaveLength(2);

    await user.click(within(screen.getByText("Alpha").closest("li")!).getByRole("button", { name: "Désactiver" }));

    expect(screen.queryByText("Texte A")).not.toBeInTheDocument();
    expect(screen.getByText("Texte B")).toBe(beta); // the very same DOM node: never removed
    expect(FakeWorker.instances).toHaveLength(2); // no worker was created
    expect(FakeWorker.instances[1].terminated).toBe(false);
  });

  it("installing a plugin does not restart the one that is already there", async () => {
    disk = [a()];
    accept(a().manifest);
    nextInstall = b();
    const user = userEvent.setup();
    render(<App />);
    const alpha = await screen.findByText("Texte A");

    await user.click(screen.getByRole("button", { name: "Installer une extension…" }));
    await user.click(await screen.findByRole("button", { name: "Accepter et activer" }));

    expect(await screen.findByText("Texte B")).toBeInTheDocument();
    expect(screen.getByText("Texte A")).toBe(alpha);
    expect(FakeWorker.instances).toHaveLength(2); // only B's worker was added
    expect(FakeWorker.instances[0].terminated).toBe(false);
  });

  it("re-enabling a plugin starts only that one", async () => {
    disk = [a(), b()];
    accept(b().manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Texte B");
    await user.click(within(screen.getByText("Alpha").closest("li")!).getByRole("button", { name: "Activer" }));
    await user.click(await screen.findByRole("button", { name: "Accepter et activer" }));
    expect(await screen.findByText("Texte A")).toBeInTheDocument();
    expect(FakeWorker.instances).toHaveLength(2);
    expect(FakeWorker.instances.every((w) => !w.terminated)).toBe(true);
  });
});

describe("settings dialog", () => {
  const configurable = (): OnDisk => ({
    manifest: makeManifest({
      id: "conf.ig",
      name: "Configurable",
      permissions: ["settings", "ui"],
      slots: ["home.main"],
      settings: [
        { key: "city", label: "Ville", type: "text", default: "Paris" },
        { key: "days", label: "Jours", type: "number", default: 3 },
        { key: "metric", label: "Métrique", type: "boolean", default: false },
      ],
    }),
    code: `async function draw() {
        const s = await epikodi.settings.get();
        epikodi.ui.set("home.main", { type: "text", text: s.city + "/" + s.days + "/" + s.metric });
      }
      epikodi.register({ onSettingsChanged: draw });
      draw();`,
  });

  it("edits text, number and boolean settings and the plugin redraws", async () => {
    const p = configurable();
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Paris/3/false")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Réglages" }));
    const dialog = await screen.findByRole("dialog", { name: "Réglages de « Configurable »" });
    const city = within(dialog).getByLabelText("Ville");
    await user.clear(city);
    await user.type(city, "Lyon");
    const days = within(dialog).getByLabelText("Jours");
    await user.clear(days);
    await user.type(days, "5");
    await user.click(within(dialog).getByLabelText("Métrique"));
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText("Lyon/5/true")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(1); // no restart needed
  });

  it("closes without saving", async () => {
    const p = configurable();
    disk = [p];
    accept(p.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris/3/false");
    await user.click(screen.getByRole("button", { name: "Réglages" }));
    await user.type(await screen.findByLabelText("Ville"), "X");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Paris/3/false")).toBeInTheDocument();
  });

  it("has no settings button for a plugin without settings", async () => {
    const p = simple({ id: "a.a" }, `"Hello"`);
    disk = [p];
    accept(p.manifest);
    render(<App />);
    await screen.findByText("Hello");
    expect(screen.queryByRole("button", { name: "Réglages" })).not.toBeInTheDocument();
  });
});

describe("arrow-key navigation and inputs drawn by a plugin", () => {
  const picker: OnDisk = {
    manifest: makeManifest({ id: "pick.er", permissions: ["ui"], slots: ["home.main"] }),
    code: `let msg = "rien";
      const draw = () => epikodi.ui.set("home.main", { type: "stack", children: [
        { type: "input", id: "q", label: "Recherche", action: "search", placeholder: "Titre" },
        { type: "list", label: "Choix", columns: 2, items: [
          { title: "A", action: "pick", value: "a" }, { title: "B", subtitle: "second", action: "pick", value: "b" }, { title: "C", action: "pick", value: "c" } ] },
        { type: "text", text: msg } ] });
      epikodi.register({ onAction: (a, v) => { msg = a + ":" + v; draw(); } });
      draw();`,
  };

  it("moves between items with the arrows, with a single tab stop", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));

    await user.tab();
    const [a, b, c] = ["A", "B", "C"].map((n) => screen.getByRole("button", { name: new RegExp(`^${n}`) }));
    expect(a).toHaveFocus();
    expect([a, b, c].map((x) => x.tabIndex)).toEqual([0, -1, -1]);

    await user.keyboard("{ArrowRight}");
    expect(b).toHaveFocus();
    expect([a, b, c].map((x) => x.tabIndex)).toEqual([-1, 0, -1]); // the tab stop follows the focus
    await user.keyboard("{ArrowDown}"); // 2 columns: nothing under B
    expect(b).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowDown}");
    expect(c).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(a).toHaveFocus();
    await user.keyboard("{End}");
    expect(c).toHaveFocus();
    await user.keyboard("{Home}");
    expect(a).toHaveFocus();
    await user.keyboard("{ArrowLeft}"); // before the first one: stays
    expect(a).toHaveFocus();
  });

  it("activates the focused item with Enter and sends its value to the plugin", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));
    await user.tab();
    await user.keyboard("{ArrowRight}{Enter}");
    expect(await screen.findByText("pick:b")).toBeInTheDocument();
  });

  it("ignores other keys inside the list", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByLabelText("Recherche"));
    await user.tab();
    await user.keyboard("x");
    expect(screen.getByRole("button", { name: /^A/ })).toHaveFocus();
  });

  it("sends the text of an input on Enter", async () => {
    disk = [picker];
    accept(picker.manifest);
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText("Recherche"), "Sintel{Enter}");
    expect(await screen.findByText("search:Sintel")).toBeInTheDocument();
  });
});

describe("themes", () => {
  const dark = { ...fromRepo("theme-salon-sombre"), code: "" };
  const light = { ...fromRepo("theme-clair-contraste"), code: "" };
  const root = document.documentElement;

  it("are listed, and switching is immediate (colors, font, scale)", async () => {
    disk = [dark, light];
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Salon sombre")).toBeInTheDocument();
    expect(FakeWorker.alive).toHaveLength(0); // a theme runs no code
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // and asks no permission

    const row = (name: string) => screen.getByText(name).closest("li")!;
    await user.click(within(row("Salon sombre")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("#0b1220");
    expect(root.style.getPropertyValue("font-size")).toBe("125%");
    expect(within(row("Salon sombre")).getByRole("button", { name: "Utilisé" })).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("theme:active")).toBe("fr.monequipe.theme-salon-sombre");

    await user.click(within(row("Clair contrasté")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("#ffffff");
    expect(root.style.getPropertyValue("font-family")).toContain("Georgia");

    await user.click(within(row("Thème par défaut")).getByRole("button", { name: "Utiliser" }));
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(localStorage.getItem("theme:active")).toBeNull();
  });

  it("explain how to get themes when none is installed", async () => {
    render(<App />);
    expect(await screen.findByText(/Aucun autre thème installé/)).toBeInTheDocument();
    expect(screen.getByText("Thème par défaut")).toBeInTheDocument();
  });

  it("change the layout of the home screen", async () => {
    disk = [dark, light, meteo];
    accept(meteo.manifest);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Paris : 12 °C");
    const home = () => document.querySelector('[data-slot-name="home.main"]')!;
    expect(home().className).toContain("sm:grid-cols-2");

    await user.click(within(screen.getByText("Salon sombre").closest("li")!).getByRole("button", { name: "Utiliser" }));
    expect(home().className).not.toContain("sm:grid-cols-2"); // "list": one column
    await user.click(within(screen.getByText("Clair contrasté").closest("li")!).getByRole("button", { name: "Utiliser" }));
    expect(home().className).toContain("lg:grid-cols-3"); // "wide"
  });

  it("the chosen theme is applied at startup", async () => {
    disk = [dark];
    localStorage.setItem("theme:active", dark.manifest.id);
    render(<App />);
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe("#0b1220"));
  });

  it("go back to the default look when the active theme is uninstalled", async () => {
    disk = [dark];
    localStorage.setItem("theme:active", dark.manifest.id);
    const user = userEvent.setup();
    render(<App />);
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe("#0b1220"));

    await user.click(within(screen.getByText("Salon sombre").closest("li")!).getByRole("button", { name: "Désinstaller" }));
    await vi.waitFor(() => expect(root.style.getPropertyValue("--background")).toBe(""));
    expect(localStorage.getItem("theme:active")).toBeNull();
  });
});

describe("local catalog", () => {
  const entry = (m: Manifest, path = `/cat/${m.id}.epkg`) => ({ path, manifest: m });

  it("lists the packages of a folder and installs one, asking for permissions", async () => {
    catalogData = [entry(meteo.manifest), { path: "/cat/bad.epkg", manifest: { id: "x" } }];
    nextInstall = meteo;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));

    const catalog = await screen.findByRole("region", { name: "Catalogue" });
    expect(within(catalog).getByText("Catalogue (1)")).toBeInTheDocument(); // the invalid package is not offered
    expect(within(catalog).getByText(/Widget/)).toBeInTheDocument();

    await user.click(within(catalog).getByRole("button", { name: "Installer Météo" }));
    expect(await screen.findByRole("dialog", { name: /Météo.*demande l'autorisation/ })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("install_plugin", { path: `/cat/${meteo.manifest.id}.epkg` });
  });

  it("says when a package is already installed, or can be updated", async () => {
    const installed = simple({ id: "a.a", name: "Alpha", version: "1.0.0" }, `"x"`);
    disk = [installed];
    accept(installed.manifest);
    catalogData = [
      entry(installed.manifest),
      entry({ ...installed.manifest, version: "2.0.0" }, "/cat/new.epkg"),
      entry(makeManifest({ id: "n.n", name: "Neuve" })),
    ];
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    const catalog = await screen.findByRole("region", { name: "Catalogue" });
    expect(within(catalog).getByRole("button", { name: "Installée Alpha" })).toBeDisabled();
    expect(within(catalog).getByRole("button", { name: "Mettre à jour Alpha" })).toBeEnabled();
    expect(within(catalog).getByRole("button", { name: "Installer Neuve" })).toBeEnabled();
  });

  it("installs a theme from the catalog without any dialog", async () => {
    const dark = { ...fromRepo("theme-salon-sombre"), code: "" };
    catalogData = [entry(dark.manifest)];
    nextInstall = dark;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(within(await screen.findByRole("region", { name: "Catalogue" })).getByText(/Thème/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Installer Salon sombre" }));
    expect(await screen.findByRole("button", { name: "Installée Salon sombre" })).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says when the folder holds nothing, can be closed, and does nothing when cancelled", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(await screen.findByText("Aucune extension (.epkg) dans ce dossier.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fermer le catalogue" }));
    expect(screen.queryByRole("region", { name: "Catalogue" })).not.toBeInTheDocument();

    vi.mocked(open).mockResolvedValue(null);
    await user.click(screen.getByRole("button", { name: "Parcourir un catalogue…" }));
    expect(screen.queryByRole("region", { name: "Catalogue" })).not.toBeInTheDocument();
  });

  it("explains an unreadable catalog", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === "list_catalog") throw "dossier illisible";
      return disk;
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Parcourir un catalogue…" }));
    expect(await screen.findByText("Catalogue illisible : dossier illisible")).toBeInTheDocument();
  });
});

describe("the three plugin types working together", () => {
  const archive = fromRepo("source-archive");
  const wiki = fromRepo("metadata-wikipedia");
  const veille = fromRepo("veille");

  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    ({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(headers),
      text: async () => JSON.stringify(body),
      arrayBuffer: async () => new TextEncoder().encode("PNG").buffer,
    }) as unknown as Response;

  function web(over: { search?: () => Response } = {}) {
    vi.mocked(tauriFetch).mockImplementation(async (input) => {
      const url = decodeURIComponent(String(input));
      if (url.includes("advancedsearch")) {
        return (
          over.search?.() ??
          reply({
            response: {
              docs: [
                { identifier: "sintel", title: "Sintel", year: "2010", licenseurl: "http://creativecommons.org/licenses/by/3.0/" },
                { identifier: "nolicense", title: "Sans licence", licenseurl: "" },
              ],
            },
          })
        );
      }
      if (url.includes("/metadata/sintel")) return reply({ files: [{ name: "notes.txt" }, { name: "Sintel 720p.mp4" }] });
      if (url.includes("summary/Sintel_(film,_2010)")) return reply({}, 404);
      if (url.includes("summary/Sintel_(film)")) {
        return reply({ type: "standard", title: "Sintel", extract: "Sintel est un court-métrage d'animation.", thumbnail: { source: "https://upload.wikimedia.org/s.png" } });
      }
      if (url.includes("upload.wikimedia.org")) return reply({}, 200, { "content-type": "image/png" });
      return reply({}, 404);
    });
  }

  async function setup(plugins: OnDisk[]) {
    disk = plugins;
    plugins.forEach((p) => accept(p.manifest));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-06T10:00:00"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);
    return user;
  }

  it("search, details from a metadata plugin, play, then the sleep timer pauses the player", async () => {
    web();
    const user = await setup([archive, wiki, veille]);

    // 1. a SOURCE plugin answers the search; contents without a license are never offered
    await user.type(await screen.findByLabelText("Rechercher un film"), "Sintel");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    const results = await screen.findByRole("group", { name: "Résultats" });
    expect(within(results).getByText("2010 · CC BY 3.0")).toBeInTheDocument();
    expect(within(results).queryByText("Sans licence")).not.toBeInTheDocument();

    // 2. a METADATA plugin fills the details
    await user.click(within(results).getByRole("button", { name: /Sintel/ }));
    const details = await screen.findByRole("article", { name: "Détails de Sintel" });
    expect(await within(details).findByText("Sintel est un court-métrage d'animation.")).toBeInTheDocument();
    expect(within(details).getByText(/Wikipédia, CC BY-SA/)).toBeInTheDocument();
    expect(within(details).getByAltText("Affiche de Sintel")).toHaveAttribute("src", expect.stringMatching(/^data:image\/png;base64,/));
    expect(within(details).getByText(/Licence : CC BY 3.0/)).toBeInTheDocument();

    // 3. playing sends events to the plugin that listens (the sleep timer)
    await user.click(within(details).getByRole("button", { name: "Lire" }));
    const playing = await screen.findByRole("region", { name: "Lecture en cours" });
    expect(within(playing).getByText(/En lecture/)).toBeInTheDocument();
    expect(getServices().player.state().url).toBe("https://archive.org/download/sintel/Sintel%20720p.mp4");
    const footer = () => within(document.querySelector('[data-slot-name="footer"]') as HTMLElement);
    expect(await footer().findByText("En lecture : Sintel")).toBeInTheDocument();

    // 4. the same plugin controls the player: after 15 minutes it pauses
    await user.click(footer().getByRole("button", { name: "15 min" }));
    expect(await footer().findByText("Pause dans 15 min")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15 * 60_000 + 10_000);
    });
    expect(getServices().player.state().status).toBe("paused");
    expect(await within(screen.getByRole("region", { name: "Lecture en cours" })).findByText(/En pause/)).toBeInTheDocument();
  });

  it("cancelling the timer, and stopping the playback, clear the timer", async () => {
    web();
    const user = await setup([veille]);
    await screen.findByRole("group", { name: "Minuteur de veille" }); // the plugin has drawn
    const footer = () => within(document.querySelector('[data-slot-name="footer"]') as HTMLElement);
    await user.click(await footer().findByRole("button", { name: "30 min" }));
    await user.click(await footer().findByRole("button", { name: "Annuler" }));
    expect(await footer().findByText("Minuteur de veille", { selector: "span" })).toBeInTheDocument();

    await act(async () => getServices().player.play({ title: "Film", url: "https://archive.org/x.mp4" }));
    await user.click(await footer().findByRole("button", { name: "15 min" }));
    await act(async () => getServices().player.stop());
    expect(await footer().findByRole("button", { name: "15 min" })).toBeInTheDocument(); // timer gone
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20 * 60_000);
    });
    expect(getServices().player.state().status).toBe("stopped");
  });

  it("the player buttons pause, resume and stop", async () => {
    web();
    const user = await setup([]);
    await act(async () => getServices().player.play({ title: "Film", url: "https://archive.org/x.mp4" }));
    const region = await screen.findByRole("region", { name: "Lecture en cours" });
    await user.click(within(region).getByRole("button", { name: "Pause" }));
    expect(await within(region).findByText(/En pause/)).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "Reprendre" }));
    expect(await within(region).findByText(/En lecture/)).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "Arrêter" }));
    expect(screen.queryByRole("region", { name: "Lecture en cours" })).not.toBeInTheDocument();
  });

  it("without a source plugin, says how to get one", async () => {
    await setup([]);
    expect(await screen.findByText(/Aucune source active/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Rechercher un film")).not.toBeInTheDocument();
  });

  it("says when a source is down or finds nothing", async () => {
    web({ search: () => reply({}, 500) });
    const user = await setup([archive]);
    await user.type(await screen.findByLabelText("Rechercher un film"), "x");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    expect(await screen.findByText(/Source « Internet Archive \(films libres\) » indisponible : HTTP 500/)).toBeInTheDocument();

    web({ search: () => reply({ response: { docs: [] } }) });
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    expect(await screen.findByText("Aucun résultat.")).toBeInTheDocument();
  });

  it("works without a metadata plugin, and builds a library you can play from", async () => {
    web();
    const user = await setup([archive]);
    await user.type(await screen.findByLabelText("Rechercher un film"), "Sintel");
    await user.click(screen.getByRole("button", { name: "Rechercher" }));
    await user.click(await screen.findByRole("button", { name: /Sintel/ }));
    expect(await screen.findByText("Pas d'informations complémentaires.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ajouter à la médiathèque" }));
    const lib = await screen.findByRole("group", { name: "Médiathèque" });
    expect(screen.getByText("Ma médiathèque (1)")).toBeInTheDocument();

    await user.click(within(lib).getByRole("button", { name: /Sintel/ }));
    expect(getServices().player.state().title).toBe("Sintel");
  });
});
