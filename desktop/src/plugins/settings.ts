import type { Manifest, SettingValue } from "./types";

export const settingsKey = (id: string) => `plugin:${id}:settings`;

/** Defaults from the manifest, overridden by what the user saved (when the type still matches). */
export function loadSettings(manifest: Manifest): Record<string, SettingValue> {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(settingsKey(manifest.id)) ?? "{}");
    if (typeof parsed === "object" && parsed !== null) saved = parsed as Record<string, unknown>;
  } catch {
    // corrupted value: fall back to defaults
  }
  const out: Record<string, SettingValue> = {};
  for (const field of manifest.settings ?? []) {
    const v = saved[field.key];
    out[field.key] = typeof v === typeof field.default ? (v as SettingValue) : field.default;
  }
  return out;
}

export function saveSettings(id: string, values: Record<string, SettingValue>) {
  localStorage.setItem(settingsKey(id), JSON.stringify(values));
}
