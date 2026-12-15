import { cn } from "cn";
import { useHealth, type HealthState } from "@/hooks/useHealth";

const COPY: Record<HealthState["status"], { text: string; dot: string }> = {
  checking: { text: "Checking upstream…", dot: "bg-zinc-400 motion-safe:animate-pulse" },
  reachable: { text: "Upstream reachable", dot: "bg-emerald-500" },
  unreachable: { text: "Upstream unreachable", dot: "bg-amber-500" },
  offline: { text: "API offline", dot: "bg-red-500" },
};

/** Small status dot fed by /api/health. The text is visible from `sm` up and always read by screen readers. */
export function HealthIndicator({ className }: { className?: string }) {
  const health = useHealth();
  const { text, dot } = COPY[health.status];

  return (
    <span
      role="status"
      className={cn("inline-flex items-center gap-2 text-xs text-muted-foreground", className)}
      title={text}
    >
      <span
        aria-hidden="true"
        className={cn("size-2.5 shrink-0 rounded-full ring-2 ring-background", dot)}
      />
      <span className="sr-only sm:not-sr-only">{text}</span>
    </span>
  );
}
