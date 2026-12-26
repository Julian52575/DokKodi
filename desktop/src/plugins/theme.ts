// Themes are plugins made of data only: colors, a font family, a text scale, a home layout.
// The values are checked here (hex colors only, readable contrast) and applied as CSS variables,
// so a theme can change the whole look at runtime but cannot inject CSS.

export const COLOR_KEYS = [
  "background", "foreground", "card", "primary", "primaryForeground", "muted", "mutedForeground", "border", "destructive",
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const FONTS = {
  sans: "ui-sans-serif, system-ui, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  serif: "ui-serif, Georgia, Cambria, 'Times New Roman', serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  rounded: "ui-rounded, 'Hiragino Maru Gothic ProN', 'Arial Rounded MT Bold', system-ui, sans-serif",
} as const;
export type FontName = keyof typeof FONTS;

export const HOME_LAYOUTS = ["grid", "list", "wide"] as const;
export type HomeLayout = (typeof HOME_LAYOUTS)[number];

export type ThemeSpec = {
  colors: Record<ColorKey, string>;
  font: FontName;
  /** Text size multiplier, 0.9 to 1.6 (a living-room screen is read from 3 m). */
  scale: number;
  homeLayout: HomeLayout;
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function rgb(hex: string): [number, number, number] {
  const h = hex.length === 4 ? Array.from(hex.slice(1), (c) => c + c).join("") : hex.slice(1);
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colors (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [text, background, minimum ratio]: WCAG 2.2 AA is 4.5 for text, 3 for interface components.
const PAIRS: [ColorKey, ColorKey, number][] = [
  ["foreground", "background", 4.5],
  ["foreground", "card", 4.5],
  ["mutedForeground", "background", 4.5],
  ["mutedForeground", "card", 4.5],
  ["primaryForeground", "primary", 4.5],
  ["primary", "background", 3],
  ["destructive", "background", 3],
  ["border", "background", 1.5],
];

export function parseTheme(raw: unknown): ThemeSpec {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
  if (!o) throw new Error("manifeste invalide : « theme » manquant");

  const rawColors = typeof o.colors === "object" && o.colors !== null ? (o.colors as Record<string, unknown>) : {};
  const colors = {} as Record<ColorKey, string>;
  for (const k of COLOR_KEYS) {
    const v = rawColors[k];
    if (typeof v !== "string" || !HEX.test(v)) throw new Error(`manifeste invalide : couleur « ${k} » (attendu #rrggbb)`);
    colors[k] = v;
  }
  for (const [fg, bg, min] of PAIRS) {
    const ratio = contrast(colors[fg], colors[bg]);
    if (ratio < min) {
      throw new Error(`thème illisible : contraste ${fg}/${bg} de ${ratio.toFixed(1)}:1 (minimum ${min}:1)`);
    }
  }

  const font = o.font ?? "sans";
  if (typeof font !== "string" || !Object.prototype.hasOwnProperty.call(FONTS, font)) {
    throw new Error("manifeste invalide : police inconnue");
  }
  const scale = o.scale ?? 1;
  if (typeof scale !== "number" || !(scale >= 0.9 && scale <= 1.6)) {
    throw new Error("manifeste invalide : « scale » doit être entre 0.9 et 1.6");
  }
  const homeLayout = o.homeLayout ?? "grid";
  if (!(HOME_LAYOUTS as readonly unknown[]).includes(homeLayout)) throw new Error("manifeste invalide : « homeLayout » inconnu");

  return { colors, font: font as FontName, scale, homeLayout: homeLayout as HomeLayout };
}

const VARS: Record<ColorKey, string[]> = {
  background: ["--background"],
  foreground: ["--foreground", "--card-foreground"],
  card: ["--card"],
  primary: ["--primary", "--ring"],
  primaryForeground: ["--primary-foreground"],
  muted: ["--muted"],
  mutedForeground: ["--muted-foreground"],
  border: ["--border", "--input"],
  destructive: ["--destructive"],
};

/** Applies a theme to the whole app at once (no reload). `null` restores the built-in look. */
export function applyTheme(spec: ThemeSpec | null, root: HTMLElement = document.documentElement) {
  for (const names of Object.values(VARS)) names.forEach((n) => root.style.removeProperty(n));
  root.style.removeProperty("font-family");
  root.style.removeProperty("font-size");
  delete root.dataset.homeLayout;
  if (!spec) return;
  for (const k of COLOR_KEYS) VARS[k].forEach((n) => root.style.setProperty(n, spec.colors[k]));
  root.style.setProperty("font-family", FONTS[spec.font]);
  root.style.setProperty("font-size", `${spec.scale * 100}%`);
  root.dataset.homeLayout = spec.homeLayout;
}
