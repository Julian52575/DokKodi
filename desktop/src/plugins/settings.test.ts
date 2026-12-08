import { beforeEach, describe, expect, it } from "vitest";
import { makeManifest } from "../test-utils/manifest";
import { loadSettings, saveSettings, settingsKey } from "./settings";

const manifest = makeManifest({
  settings: [
    { key: "city", label: "Ville", type: "text", default: "Paris" },
    { key: "days", label: "Jours", type: "number", default: 3 },
    { key: "metric", label: "Métrique", type: "boolean", default: true },
  ],
});

beforeEach(() => localStorage.clear());

describe("plugin settings", () => {
  it("falls back to the manifest defaults", () => {
    expect(loadSettings(manifest)).toEqual({ city: "Paris", days: 3, metric: true });
  });

  it("returns what the user saved", () => {
    saveSettings(manifest.id, { city: "Lyon", days: 5, metric: false });
    expect(loadSettings(manifest)).toEqual({ city: "Lyon", days: 5, metric: false });
  });

  it("ignores saved values of the wrong type or for unknown keys", () => {
    saveSettings(manifest.id, { city: 42 as unknown as string, extra: "x", days: 7 });
    expect(loadSettings(manifest)).toEqual({ city: "Paris", days: 7, metric: true });
  });

  it("survives corrupted or non-object storage", () => {
    localStorage.setItem(settingsKey(manifest.id), "{nope");
    expect(loadSettings(manifest).city).toBe("Paris");
    localStorage.setItem(settingsKey(manifest.id), "null");
    expect(loadSettings(manifest).city).toBe("Paris");
  });

  it("returns nothing for a plugin without settings", () => {
    expect(loadSettings(makeManifest())).toEqual({});
  });
});
