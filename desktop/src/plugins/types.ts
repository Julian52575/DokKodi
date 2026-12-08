import { parseTheme, type ThemeSpec } from "./theme";

export const PERMISSIONS = [
  "network", "storage", "settings", "ui", "library.read", "playback.control", "playback.events",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PLUGIN_TYPES = ["source", "metadata", "widget", "theme"] as const;
export type PluginType = (typeof PLUGIN_TYPES)[number];

/** Places of the app where a plugin can show its own components. Add one here + a <Slot/> in the layout. */
export const SLOTS = {
  "header.left": "En-tête (gauche)",
  "header.right": "En-tête (droite)",
  "home.top": "Accueil (haut)",
  "home.main": "Accueil (zone principale)",
  "home.bottom": "Accueil (bas)",
  footer: "Pied de page",
} as const;
export type Slot = keyof typeof SLOTS;
export const isSlot = (v: unknown): v is Slot => typeof v === "string" && Object.prototype.hasOwnProperty.call(SLOTS, v);

export type SettingValue = string | number | boolean;
export type SettingField = {
  key: string;
  label: string;
  type: "text" | "number" | "boolean";
  default: SettingValue;
};

export type Manifest = {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  type: PluginType;
  permissions: Permission[];
  network?: { hosts: string[] };
  /** Slots the plugin may draw in. Required (and only allowed) with the "ui" permission. */
  slots?: Slot[];
  settings?: SettingField[];
  /** Only for `type: "theme"`: the look to apply. A theme has no code, no permission, no slot. */
  theme?: ThemeSpec;
};

export type Installed = { manifest: Manifest; code: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  if (typeof v !== "string" || v.trim() === "") {
    throw new Error(`manifeste invalide : « ${key} » manquant`);
  }
  return v;
}

function parseSetting(raw: unknown): SettingField {
  if (!isRecord(raw)) throw new Error("manifeste invalide : réglage incorrect");
  const type = raw.type;
  if (type !== "text" && type !== "number" && type !== "boolean") {
    throw new Error("manifeste invalide : type de réglage inconnu");
  }
  if (typeof raw.default !== (type === "text" ? "string" : type)) {
    throw new Error("manifeste invalide : valeur par défaut du réglage incorrecte");
  }
  return { key: text(raw, "key"), label: text(raw, "label"), type, default: raw.default as SettingValue };
}

/** The manifest comes from a third party: check every field before trusting it. */
export function parseManifest(raw: unknown): Manifest {
  if (!isRecord(raw)) throw new Error("manifeste invalide");

  const type = text(raw, "type");
  if (!(PLUGIN_TYPES as readonly string[]).includes(type)) {
    throw new Error(`manifeste invalide : type « ${type} » inconnu`);
  }

  if (!Array.isArray(raw.permissions)) {
    throw new Error("manifeste invalide : « permissions » doit être une liste");
  }
  for (const p of raw.permissions) {
    if (!(PERMISSIONS as readonly unknown[]).includes(p)) {
      throw new Error(`manifeste invalide : permission « ${String(p)} » inconnue`);
    }
  }

  const manifest: Manifest = {
    id: text(raw, "id"),
    name: text(raw, "name"),
    version: text(raw, "version"),
    author: text(raw, "author"),
    description: text(raw, "description"),
    type: type as PluginType,
    permissions: [...new Set(raw.permissions as Permission[])],
  };

  if (raw.network !== undefined) {
    const hosts = isRecord(raw.network) ? raw.network.hosts : undefined;
    if (!Array.isArray(hosts) || !hosts.every((h) => typeof h === "string" && h !== "")) {
      throw new Error("manifeste invalide : « network.hosts » doit être une liste de textes");
    }
    manifest.network = { hosts: hosts as string[] };
  }

  const slots = raw.slots ?? [];
  if (!Array.isArray(slots) || !slots.every(isSlot)) {
    throw new Error("manifeste invalide : « slots » contient une zone inconnue");
  }
  if (manifest.permissions.includes("ui") !== (slots.length > 0)) {
    throw new Error("manifeste invalide : la permission « ui » et « slots » vont ensemble");
  }
  if (slots.length > 0) manifest.slots = [...new Set(slots)];

  if (type === "theme") {
    if (manifest.permissions.length > 0 || manifest.slots || manifest.network) {
      throw new Error("manifeste invalide : un thème ne demande ni permission, ni zone, ni accès réseau");
    }
    manifest.theme = parseTheme(raw.theme);
  } else if (raw.theme !== undefined) {
    throw new Error("manifeste invalide : « theme » est réservé au type « theme »");
  }

  if (raw.settings !== undefined) {
    if (!Array.isArray(raw.settings)) throw new Error("manifeste invalide : « settings » doit être une liste");
    manifest.settings = raw.settings.map(parseSetting);
  }
  return manifest;
}
