import type { UsageReport } from "@shared/types";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest, isAbortError } from "@/lib/api";
import type { TimeRange } from "@/lib/usage";
import { markSignedOut } from "./useSession";

export type UsageState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; report: UsageReport };

type Settled = Exclude<UsageState, { status: "loading" }> & { request: string };

/**
 * API usage for a time range (GET /api/usage). Refetches when the range or the
 * token filter changes and aborts the stale request. Pass a null range to skip
 * fetching (e.g. while a custom range is invalid).
 */
export function useUsage(range: TimeRange | null, tokens: string[] | null) {
  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);

  let request: string | null = null;
  if (range) {
    const params = new URLSearchParams({
      from: range.from.toISOString(),
      to: range.to.toISOString(),
    });
    if (tokens?.length) params.set("tokens", tokens.join(","));
    request = `/api/usage?${params.toString()}`;
  }

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    apiRequest<UsageReport>(request, { signal: controller.signal })
      .then((report) => setSettled({ request, status: "ready", report }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        if (error instanceof ApiError && error.code === "UNAUTHORIZED") markSignedOut();
        setSettled({ request, status: "error", error });
      });
    return () => controller.abort();
  }, [request, attempt]);

  const reload = useCallback(() => {
    setSettled(null);
    setAttempt((n) => n + 1);
  }, []);

  // Until the answer to the current request arrives the state is loading; the
  // previous report stays available so the page can hold its frame meanwhile.
  const current = settled?.request === request;
  const state: UsageState = settled && current ? settled : { status: "loading" };
  const previous = !current && settled?.status === "ready" ? settled.report : null;
  return { state, previous, reload };
}
