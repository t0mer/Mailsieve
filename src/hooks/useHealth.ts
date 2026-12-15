import { useEffect, useState } from "react";
import { getHealth } from "@/lib/api";

export const HEALTH_REFRESH_MS = 60_000;

export type HealthState =
  | { status: "checking" }
  | { status: "reachable" | "unreachable"; version: string }
  | { status: "offline" };

/** Polls /api/health every 60 s and whenever the tab becomes visible again. */
export function useHealth(): HealthState {
  const [state, setState] = useState<HealthState>({ status: "checking" });

  useEffect(() => {
    let controller: AbortController | null = null;

    const refresh = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      getHealth(current.signal).then(
        (health) =>
          setState({
            // Anything but an explicit "reachable" (e.g. a malformed body) counts as unreachable.
            status: health.upstream === "reachable" ? "reachable" : "unreachable",
            version: String(health.version),
          }),
        () => {
          if (!current.signal.aborted) setState({ status: "offline" });
        },
      );
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };

    refresh();
    const timer = window.setInterval(refresh, HEALTH_REFRESH_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      controller?.abort();
    };
  }, []);

  return state;
}
