import type { HistoryEntry } from "@shared/types";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest, isAbortError } from "@/lib/api";
import { markSignedOut } from "./useSession";

export type { HistoryEntry };

export type HistoryState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; entries: HistoryEntry[] };

/** GET /api/history; a body without an `entries` array counts as a bad response. */
async function fetchHistory(signal?: AbortSignal): Promise<HistoryEntry[]> {
  const body = await apiRequest<{ entries?: unknown }>("/api/history", { signal });
  if (!Array.isArray(body.entries)) {
    throw new ApiError("INTERNAL", "Unexpected history response.", 200, null);
  }
  return body.entries as HistoryEntry[];
}

/** A 401 means the session ended: update the session so the route guard redirects. */
function handleAuthError(error: unknown): void {
  if (error instanceof ApiError && error.code === "UNAUTHORIZED") markSignedOut();
}

/** The server-side history (GET /api/history), with delete and clear. */
export function useHistory() {
  const [state, setState] = useState<HistoryState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchHistory(controller.signal)
      .then((entries) => setState({ status: "ready", entries }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        handleAuthError(error);
        setState({ status: "error", error });
      });
    return () => controller.abort();
  }, [attempt]);

  /** Shows the loading state and fetches again (error-state retry). */
  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Fetches in the background, keeping the current list on screen, and returns the new list. */
  const refresh = useCallback(async (): Promise<HistoryEntry[]> => {
    try {
      const entries = await fetchHistory();
      setState({ status: "ready", entries });
      return entries;
    } catch (error) {
      handleAuthError(error);
      throw error;
    }
  }, []);

  const remove = useCallback(async (entry: HistoryEntry) => {
    try {
      await apiRequest<null>(`/api/history/${encodeURIComponent(entry.id)}`, {
        init: { method: "DELETE" },
      });
    } catch (error) {
      // Already gone on the server is fine: drop it locally too.
      if (!(error instanceof ApiError && error.code === "NOT_FOUND")) {
        handleAuthError(error);
        throw error;
      }
    }
    setState((s) =>
      s.status === "ready" ? { ...s, entries: s.entries.filter((e) => e.id !== entry.id) } : s,
    );
  }, []);

  const clear = useCallback(async () => {
    try {
      await apiRequest<null>("/api/history", { init: { method: "DELETE" } });
    } catch (error) {
      handleAuthError(error);
      throw error;
    }
    setState({ status: "ready", entries: [] });
  }, []);

  return { state, reload, refresh, remove, clear };
}
