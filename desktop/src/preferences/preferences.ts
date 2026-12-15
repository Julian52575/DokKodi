import { MESSAGES, type Language } from "@/i18n/messages";

/**
 * Display and accessibility preferences (WCAG 2.2 AA, see docs/graphic-gidelines). To add one:
 * a field here, its default, its check in `sanitize`, its effect in `applyPreferences` (and
 * `src/styles/dokkodi.css`), then its control in the settings page.
 */

/** Text size, as a factor of the normal size: 90 % to 200 % in steps of 5 % (the guidelines ask for at least +40 %). */
export const TEXT_SCALE = { min: 0.9, max: 2, step: 0.05, default: 1 } as const;

/** Clamps to the range and snaps to a step, so 1.2 is exactly 1.2 (no 1.2000000000000002). */
export function clampTextScale(value: number): number {
  const snapped = Math.round(value / TEXT_SCALE.step) * TEXT_SCALE.step;
  return +Math.min(TEXT_SCALE.max, Math.max(TEXT_SCALE.min, snapped)).toFixed(2);
}

export const FONTS = ["default", "system", "readable", "dyslexic"] as const;
export type FontChoice = (typeof FONTS)[number];

export const COLOR_FILTERS = ["none", "protanopia", "deuteranopia", "tritanopia", "grayscale"] as const;
export type ColorFilter = (typeof COLOR_FILTERS)[number];

export type Preferences = {
  language: Language;
  textScale: number;
  font: FontChoice;
  colorFilter: ColorFilter;
  highContrast: boolean;
  reduceMotion: boolean;
};

const systemLanguage = (): Language => (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en");
const systemReducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const systemHighContrast = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-contrast: more)").matches;

/** First launch: follows the system's language, motion and contrast settings. */
export const defaultPreferences = (): Preferences => ({
  language: systemLanguage(),
  textScale: TEXT_SCALE.default,
  font: "default",
  colorFilter: "none",
  highContrast: systemHighContrast(),
  reduceMotion: systemReducedMotion(),
});

const oneOf = <T>(values: readonly T[], v: unknown, fallback: T): T => (values.includes(v as T) ? (v as T) : fallback);

/** Keeps the valid fields of a stored value: an old or hand-edited one never breaks the app. */
export function sanitize(raw: unknown): Preferences {
  const d = defaultPreferences();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  return {
    language: oneOf(Object.keys(MESSAGES) as Language[], r.language, d.language),
    textScale: typeof r.textScale === "number" && Number.isFinite(r.textScale) ? clampTextScale(r.textScale) : d.textScale,
    font: oneOf(FONTS, r.font, d.font),
    colorFilter: oneOf(COLOR_FILTERS, r.colorFilter, d.colorFilter),
    highContrast: typeof r.highContrast === "boolean" ? r.highContrast : d.highContrast,
    reduceMotion: typeof r.reduceMotion === "boolean" ? r.reduceMotion : d.reduceMotion,
  };
}

export const STORAGE_KEY = "dokkodi.preferences";

export function loadPreferences(): Preferences {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return defaultPreferences();
  }
}

export const savePreferences = (p: Preferences) => localStorage.setItem(STORAGE_KEY, JSON.stringify(p));

/** The id of the SVG filter (rendered by `PreferencesProvider`) for a color filter. */
export const filterId = (f: Exclude<ColorFilter, "none">) => `dk-filter-${f}`;

/** Sets the preferences on `<html>`: CSS reads the data attributes, rem sizes follow the font size. */
export function applyPreferences(root: HTMLElement, p: Preferences) {
  root.lang = p.language;
  root.style.fontSize = `${Math.round(clampTextScale(p.textScale) * 100)}%`;
  root.dataset.dkFont = p.font;
  root.dataset.dkContrast = p.highContrast ? "high" : "normal";
  root.dataset.dkMotion = p.reduceMotion ? "reduced" : "full";
  root.style.filter = p.colorFilter === "none" ? "" : `url(#${filterId(p.colorFilter)})`;
}

// --- Color-blindness filters -------------------------------------------------------------
// Daltonization: simulate what the viewer sees (Machado et al. 2009, severity 1), take the
// difference with the real colors, and move that lost information into the channels the viewer
// still perceives. The result is an `feColorMatrix` (4×5, row-major) applied to the whole page.

type M3 = [number, number, number, number, number, number, number, number, number];

const SIMULATION: Record<"protanopia" | "deuteranopia" | "tritanopia", M3> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

/** Where the lost information goes: red/green losses to green and blue, blue losses to red and green. */
const SHIFT: Record<keyof typeof SIMULATION, M3> = {
  protanopia: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  deuteranopia: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  tritanopia: [1, 0, 0.7, 0, 1, 0.7, 0, 0, 0],
};

const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul = (a: M3, b: M3) => a.map((_, k) => [0, 1, 2].reduce((s, j) => s + a[Math.floor(k / 3) * 3 + j] * b[j * 3 + (k % 3)], 0)) as M3;
const add = (a: M3, b: M3) => a.map((v, k) => v + b[k]) as M3;
const sub = (a: M3, b: M3) => a.map((v, k) => v - b[k]) as M3;

/** Correction = I + Shift · (I − Simulation). */
export const daltonize = (kind: keyof typeof SIMULATION): M3 => add(I3, mul(SHIFT[kind], sub(I3, SIMULATION[kind])));

const LUMA: M3 = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];

/** `feColorMatrix` values: each 3×3 row, then no offset, alpha kept. */
export function colorMatrix(f: Exclude<ColorFilter, "none">): string {
  const m = f === "grayscale" ? LUMA : daltonize(f);
  const rows = [0, 1, 2].map((r) => [...m.slice(r * 3, r * 3 + 3).map((v) => +v.toFixed(4)), 0, 0].join(" "));
  return [...rows, "0 0 0 1 0"].join("  ");
}
