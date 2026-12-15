import { createLocalStore } from "./local-store";
import { STORAGE_KEYS } from "./storage";

export const MIN_BULK_DELAY_MS = 250;
export const DEFAULT_BULK_DELAY_MS = 500;

export interface Settings {
  /** Bearer token for servers that set API_TOKEN. Stored only in this browser. */
  apiToken: string;
  bulkDelayMs: number;
  /** Default state of the "Bypass cache" switch. */
  defaultFresh: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  apiToken: "",
  bulkDelayMs: DEFAULT_BULK_DELAY_MS,
  defaultFresh: false,
};

export function sanitizeSettings(raw: unknown): Settings {
  const value = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const delay = value.bulkDelayMs;
  return {
    apiToken: typeof value.apiToken === "string" ? value.apiToken : DEFAULT_SETTINGS.apiToken,
    bulkDelayMs:
      typeof delay === "number" && Number.isFinite(delay)
        ? Math.max(MIN_BULK_DELAY_MS, Math.round(delay))
        : DEFAULT_SETTINGS.bulkDelayMs,
    defaultFresh:
      typeof value.defaultFresh === "boolean" ? value.defaultFresh : DEFAULT_SETTINGS.defaultFresh,
  };
}

export const settingsStore = createLocalStore(STORAGE_KEYS.settings, sanitizeSettings);

export function useSettings(): Settings {
  return settingsStore.use();
}

export function updateSettings(patch: Partial<Settings>): void {
  settingsStore.set((current) => sanitizeSettings({ ...current, ...patch }));
}
