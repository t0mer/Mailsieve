import { useEffect, useState } from "react";

/**
 * Seconds left of a `seconds`-long wait that began at `startedAt` (ms epoch).
 * Pass null to deactivate. Re-renders a few times per second while running.
 */
export function useCountdown(seconds: number | null, startedAt: number): number {
  const [now, setNow] = useState(startedAt);

  useEffect(() => {
    if (!seconds) return;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 250);
    const stop = window.setTimeout(() => window.clearInterval(timer), seconds * 1000 + 500);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(stop);
      window.clearInterval(timer);
    };
  }, [seconds, startedAt]);

  if (!seconds) return 0;
  // A stale `now` from before startedAt clamps to the full wait rather than overshooting.
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  return Math.max(0, seconds - elapsed);
}
