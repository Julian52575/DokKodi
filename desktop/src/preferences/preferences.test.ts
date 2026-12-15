import { afterEach, expect, it, vi } from "vitest";
import { applyPreferences, clampTextScale, colorMatrix, daltonize, defaultPreferences, loadPreferences, sanitize, savePreferences, STORAGE_KEY } from "./preferences";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("follows the system on first launch", () => {
  vi.stubGlobal("navigator", { language: "fr-FR" });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
  expect(defaultPreferences()).toEqual({ language: "fr", textScale: 1, font: "default", colorFilter: "none", highContrast: false, reduceMotion: true });
  vi.stubGlobal("navigator", { language: "de-DE" });
  expect(defaultPreferences().language).toBe("en");
});

it("keeps only valid stored values", () => {
  const d = defaultPreferences();
  expect(sanitize(null)).toEqual(d);
  expect(sanitize({ language: "fr", textScale: 1.4, font: "comic", colorFilter: "tritanopia", highContrast: "yes", reduceMotion: true })).toEqual({
    ...d,
    language: "fr",
    textScale: 1.4,
    colorFilter: "tritanopia",
    reduceMotion: true,
  });
});

it("keeps the text scale in range, on a 5% step", () => {
  expect(clampTextScale(1.37)).toBe(1.35);
  expect(clampTextScale(1.2000000001)).toBe(1.2);
  expect(clampTextScale(5)).toBe(2);
  expect(clampTextScale(0.2)).toBe(0.9);
  expect(sanitize({ textScale: 1.73 }).textScale).toBe(1.75);
  expect(sanitize({ textScale: "big" }).textScale).toBe(1);
  expect(sanitize({ textScale: Number.NaN }).textScale).toBe(1);
});

it("loads what was saved, and survives garbage", () => {
  const p = { ...defaultPreferences(), font: "dyslexic" as const, highContrast: true };
  savePreferences(p);
  expect(loadPreferences()).toEqual(p);
  localStorage.setItem(STORAGE_KEY, "{oops");
  expect(loadPreferences()).toEqual(defaultPreferences());
});

it("applies the preferences to the root element", () => {
  const root = document.createElement("html");
  applyPreferences(root, { language: "fr", textScale: 1.2, font: "readable", colorFilter: "deuteranopia", highContrast: true, reduceMotion: true });
  expect(root.lang).toBe("fr");
  expect(root.style.fontSize).toBe("120%");
  expect(root.dataset).toMatchObject({ dkFont: "readable", dkContrast: "high", dkMotion: "reduced" });
  expect(root.style.filter).toContain("dk-filter-deuteranopia");
  applyPreferences(root, { ...defaultPreferences(), colorFilter: "none" });
  expect(root.style.filter).toBe("");
  expect(root.dataset).toMatchObject({ dkContrast: "normal", dkMotion: "full" });
});

it("builds color matrices that keep white white and alpha untouched", () => {
  for (const f of ["protanopia", "deuteranopia", "tritanopia", "grayscale"] as const) {
    const values = colorMatrix(f).split(/\s+/).map(Number);
    expect(values).toHaveLength(20);
    expect(values.slice(15)).toEqual([0, 0, 0, 1, 0]);
    for (let row = 0; row < 3; row++) expect(values[row * 5] + values[row * 5 + 1] + values[row * 5 + 2]).toBeCloseTo(1, 2);
  }
  // Daltonization changes colors: it is not the identity.
  expect(daltonize("protanopia")).not.toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
});
