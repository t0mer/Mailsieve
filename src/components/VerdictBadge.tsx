import { cn } from "cn";
import type { Verdict } from "@shared/types";
import { VERDICT_META } from "@/lib/verdict-meta";

interface VerdictBadgeProps {
  verdict: Verdict;
  size?: "sm" | "lg";
  className?: string;
}

/** Verdict pill: colour + icon + text label, never colour alone. */
export function VerdictBadge({ verdict, size = "sm", className }: VerdictBadgeProps) {
  const { label, icon: Icon, badge } = VERDICT_META[verdict];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium whitespace-nowrap ring-1 ring-inset",
        size === "lg" ? "px-3.5 py-1.5 text-base" : "px-2.5 py-0.5 text-xs",
        badge,
        className,
      )}
    >
      <Icon aria-hidden="true" className={size === "lg" ? "size-5" : "size-3.5"} />
      {label}
    </span>
  );
}
