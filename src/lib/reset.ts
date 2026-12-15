import { historyStore } from "@/hooks/useHistory";
import { setThemeMode } from "@/hooks/useTheme";
import { settingsStore } from "./settings";
import { STORAGE_KEYS, writeString } from "./storage";

/** Removes every Mailsieve key from localStorage and resets the in-memory stores. */
export function resetLocalData(): void {
  for (const key of Object.values(STORAGE_KEYS)) writeString(key, null);
  historyStore.reload();
  settingsStore.reload();
  setThemeMode("system");
}
