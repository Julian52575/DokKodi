/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, contrast, FONTS, parseTheme } from "./theme";

const colors = {
  background: "#ffffff", foreground: "#111111", card: "#f3f4f6", primary: "#0b5cad", primaryForeground: "#ffffff",
  muted: "#e5e7eb", mutedForeground: "#374151", border: "#6b7280", destructive: "#b00020",
};
const valid = { colors, font: "serif", scale: 1.2, homeLayout: "wide" };

afterEach(() => applyTheme(null));

describe("contrast", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });
  it("accepts short hex and ignores the order of the colors", () => {
    expect(contrast("#fff", "#000")).toBeCloseTo(21, 0);
    expect(contrast("#000", "#fff")).toBeCloseTo(21, 0);
  });
});

describe("parseTheme", () => {
  it("accepts a readable theme", () => {
    expect(parseTheme(valid)).toEqual(valid);
  });

  it("uses defaults for font, scale and layout", () => {
    expect(parseTheme({ colors })).toMatchObject({ font: "sans", scale: 1, homeLayout: "grid" });
  });

  it("refuses text that is hard to read (below 4.5:1)", () => {
    expect(() => parseTheme({ colors: { ...colors, foreground: "#999999" } })).toThrow(/contraste foreground\/background/);
    expect(() => parseTheme({ colors: { ...colors, mutedForeground: "#aaaaaa" } })).toThrow(/mutedForeground/);
    expect(() => parseTheme({ colors: { ...colors, primaryForeground: "#0b5cae" } })).toThrow(/primaryForeground\/primary/);
  });

  it("refuses interface colors that vanish on the background", () => {
    expect(() => parseTheme({ colors: { ...colors, primary: "#f0f0f0", primaryForeground: "#000000" } })).toThrow(/primary\/background/);
    expect(() => parseTheme({ colors: { ...colors, border: "#fefefe" } })).toThrow(/border/);
  });

  it.each([
    ["missing", undefined],
    ["a text", "dark"],
    ["no colors", {}],
    ["a color that is not hex", { colors: { ...colors, primary: "red" } }],
    ["a css injection", { colors: { ...colors, primary: "#fff; background:url(//evil)" } }],
    ["a missing color", { colors: { ...colors, card: undefined } }],
    ["an unknown font", { colors, font: "Comic Sans" }],
    ["a prototype font name", { colors, font: "constructor" }],
    ["a text too small", { colors, scale: 0.5 }],
    ["a text too big", { colors, scale: 3 }],
    ["a scale that is not a number", { colors, scale: "big" }],
    ["an unknown layout", { colors, homeLayout: "carousel" }],
  ])("rejects %s", (_l, raw) => {
    expect(() => parseTheme(raw)).toThrow();
  });
});

describe("applyTheme", () => {
  const root = document.documentElement;

  it("applies colors, font, scale and layout, then restores the default", () => {
    applyTheme(parseTheme(valid));
    expect(root.style.getPropertyValue("--background")).toBe("#ffffff");
    expect(root.style.getPropertyValue("--card-foreground")).toBe("#111111");
    expect(root.style.getPropertyValue("--ring")).toBe("#0b5cad");
    expect(root.style.getPropertyValue("font-family")).toContain("Georgia");
    expect(root.style.getPropertyValue("font-size")).toBe("120%");
    expect(root.dataset.homeLayout).toBe("wide");

    applyTheme(null);
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("font-size")).toBe("");
    expect(root.dataset.homeLayout).toBeUndefined();
  });

  it("switches from one theme to another without leftovers", () => {
    applyTheme(parseTheme(valid));
    applyTheme(parseTheme({ colors: { ...colors, background: "#000000", foreground: "#ffffff", card: "#111111", primary: "#33ccff", primaryForeground: "#000000", muted: "#222222", mutedForeground: "#dddddd", border: "#666666", destructive: "#ff6666" }, font: "mono" }));
    expect(root.style.getPropertyValue("--background")).toBe("#000000");
    expect(root.style.getPropertyValue("font-family")).toBe(FONTS.mono);
    expect(root.dataset.homeLayout).toBe("grid");
  });
});

describe("the themes shipped in plugins/", () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../plugins");
  it.each(["theme-salon-sombre", "theme-clair-contraste"])("%s is complete and readable", (name) => {
    const manifest = JSON.parse(readFileSync(resolve(dir, name, "manifest.json"), "utf8"));
    expect(manifest.type).toBe("theme");
    expect(() => parseTheme(manifest.theme)).not.toThrow();
  });
  it("the two themes really differ (colors, font, layout)", () => {
    const a = JSON.parse(readFileSync(resolve(dir, "theme-salon-sombre/manifest.json"), "utf8")).theme;
    const b = JSON.parse(readFileSync(resolve(dir, "theme-clair-contraste/manifest.json"), "utf8")).theme;
    expect(a.colors.background).not.toBe(b.colors.background);
    expect(a.font).not.toBe(b.font);
    expect(a.homeLayout).not.toBe(b.homeLayout);
  });
});
