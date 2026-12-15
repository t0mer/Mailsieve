import type { ApiTokenInfo, CreatedApiToken } from "@shared/types";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest, isAbortError } from "@/lib/api";
import { markSignedOut } from "./useSession";

export type ApiTokensState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; tokens: ApiTokenInfo[] };

async function fetchTokens(signal?: AbortSignal): Promise<ApiTokenInfo[]> {
  const body = await apiRequest<{ tokens?: unknown }>("/api/tokens", { signal });
  if (!Array.isArray(body.tokens)) {
    throw new ApiError("INTERNAL", "Unexpected tokens response.", 200, null);
  }
  return body.tokens as ApiTokenInfo[];
}

/** A 401 means the session ended: update the session so the route guard redirects. */
function handleAuthError(error: unknown): void {
  if (error instanceof ApiError && error.code === "UNAUTHORIZED") markSignedOut();
}

/** API tokens (GET /api/tokens), with create and revoke. The full token is never kept here. */
export function useApiTokens() {
  const [state, setState] = useState<ApiTokensState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchTokens(controller.signal)
      .then((tokens) => setState({ status: "ready", tokens }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        handleAuthError(error);
        setState({ status: "error", error });
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Returns the new token so the caller can show it once. */
  const create = useCallback(async (name: string): Promise<CreatedApiToken> => {
    try {
      const created = await apiRequest<CreatedApiToken>("/api/tokens", {
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        },
      });
      setState((s) => (s.status === "ready" ? { ...s, tokens: [created.entry, ...s.tokens] } : s));
      return created;
    } catch (error) {
      handleAuthError(error);
      throw error;
    }
  }, []);

  const revoke = useCallback(async (token: ApiTokenInfo) => {
    try {
      await apiRequest<null>(`/api/tokens/${encodeURIComponent(token.id)}`, {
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
      s.status === "ready" ? { ...s, tokens: s.tokens.filter((t) => t.id !== token.id) } : s,
    );
  }, []);

  return { state, reload, create, revoke };
}
