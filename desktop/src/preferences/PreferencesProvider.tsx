import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createTranslator } from "@/i18n/messages";
import { PreferencesContext, type PreferencesContextValue } from "./context";
import {
  applyPreferences,
  COLOR_FILTERS,
  colorMatrix,
  defaultPreferences,
  filterId,
  loadPreferences,
  savePreferences,
  type ColorFilter,
  type Preferences,
} from "./preferences";

const FILTERS = COLOR_FILTERS.filter((f): f is Exclude<ColorFilter, "none"> => f !== "none");

/** The SVG filters the color-blindness setting points `<html>` at. Hidden, but not `display: none`: filters there are ignored. */
function ColorFilterDefs() {
  return (
    <svg aria-hidden="true" focusable="false" width="0" height="0" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <defs>
        {FILTERS.map((f) => (
          <filter key={f} id={filterId(f)}>
            <feColorMatrix type="matrix" values={colorMatrix(f)} />
          </filter>
        ))}
      </defs>
    </svg>
  );
}

/** Holds the preferences, saves them and applies them to the whole document. */
export function PreferencesProvider({ children, initial }: { children: ReactNode; initial?: Preferences }) {
  const [preferences, setPreferences] = useState<Preferences>(() => initial ?? loadPreferences());

  useEffect(() => {
    savePreferences(preferences);
    applyPreferences(document.documentElement, preferences);
  }, [preferences]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      preferences,
      update: (patch) => setPreferences((p) => ({ ...p, ...patch })),
      reset: () => setPreferences(defaultPreferences()),
      t: createTranslator(preferences.language),
    }),
    [preferences],
  );

  return (
    <PreferencesContext.Provider value={value}>
      <ColorFilterDefs />
      {children}
    </PreferencesContext.Provider>
  );
}
