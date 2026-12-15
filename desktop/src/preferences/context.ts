import { createContext, useContext } from "react";
import { createTranslator, type Translate } from "@/i18n/messages";
import { defaultPreferences, type Preferences } from "./preferences";

export type PreferencesContextValue = {
  preferences: Preferences;
  update: (patch: Partial<Preferences>) => void;
  reset: () => void;
  t: Translate;
};

const fallback = defaultPreferences();

/** Without a provider (isolated tests, plugin panels) the defaults apply and nothing is saved. */
export const PreferencesContext = createContext<PreferencesContextValue>({
  preferences: fallback,
  update: () => {},
  reset: () => {},
  t: createTranslator(fallback.language),
});

export const usePreferences = () => useContext(PreferencesContext);

/** The translator of the interface language. */
export const useT = () => useContext(PreferencesContext).t;
