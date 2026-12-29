import { COLORS } from "./theme";

export const DEFAULT_SETTINGS = {
  dark: false,
  snapOn: true,
  gridOn: true,
  autoFocus: true,
  linksOn: true,
  defaultColor: COLORS.card,
  soundOn: true,
  language: "en",
} as const;

// Keep the original keys so preferences from previous versions still load.
export const SETTINGS_STORAGE_KEYS = {
  dark: "airboard:dark",
  snapOn: "cholo:snap",
  gridOn: "cholo:grid",
  autoFocus: "cholo:autofocus",
  linksOn: "cholo:links",
  defaultColor: "cholo:card-color",
  soundOn: "cholo:sound",
  language: "cholo:lang",
} as const;

export function clearStoredSettings() {
  for (const key of Object.values(SETTINGS_STORAGE_KEYS)) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Reset in-memory preferences even when browser storage is unavailable.
    }
  }
}