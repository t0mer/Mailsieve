import { readJson, writeJson, writeString } from "./storage";

/** History used to live in this key; it now lives on the server. */
const LEGACY_HISTORY_KEY = "mailsieve-history";

/**
 * One-time cleanup of data older versions kept in localStorage: the browser
 * history and the saved API token (the browser now signs in instead).
 */
export function cleanupLegacyStorage(): void {
  writeString(LEGACY_HISTORY_KEY, null);
  const settings = readJson<unknown>("mailsieve-settings", null);
  if (typeof settings === "object" && settings !== null && "apiToken" in settings) {
    const { apiToken: _dropped, ...rest } = settings as Record<string, unknown>;
    void _dropped;
    writeJson("mailsieve-settings", rest);
  }
}
