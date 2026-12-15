/** localStorage keys used by the app. Everything stays in the browser. */
export const STORAGE_KEYS = {
  theme: "mailsieve-theme",
  sidebarCollapsed: "mailsieve-sidebar-collapsed",
  history: "mailsieve-history",
  settings: "mailsieve-settings",
} as const;

/** Reads a raw string; returns null when storage is unavailable (private mode, quota, etc.). */
export function readString(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeString(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage unavailable or full: the preference simply won't persist.
  }
}

/** Reads JSON; any parse failure yields the fallback so corrupt data never crashes the UI. */
export function readJson<T>(key: string, fallback: T): T {
  const raw = readString(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  writeString(key, JSON.stringify(value));
}

/** True when localStorage can be written (false in some private modes or when blocked). */
export function isStorageAvailable(): boolean {
  try {
    const probe = "mailsieve-probe";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}
