import { Check, Minus, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "cn";
import type { CheckResult } from "@shared/types";
import { SIEVE_STAGES, STAGE_STEP_MS, stageOutcomes, type StageOutcome } from "@/lib/sieve";

type StageState = StageOutcome | "pending" | "active" | "lit";

const OUTCOME_TEXT: Record<StageOutcome, string> = {
  pass: "passed",
  fail: "failed",
  warn: "needs attention",
  skip: "skipped",
};

const STATE_STYLE: Record<StageState, string> = {
  pending: "border-border bg-muted/40 text-muted-foreground",
  lit: "border-primary/40 bg-primary/10 text-foreground",
  active: "border-primary bg-primary/15 text-foreground motion-safe:animate-pulse",
  pass: "border-emerald-600/40 bg-emerald-100 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-950 dark:text-emerald-300",
  fail: "border-red-600/40 bg-red-100 text-red-800 dark:border-red-400/40 dark:bg-red-950 dark:text-red-300",
  warn: "border-amber-600/40 bg-amber-100 text-amber-900 dark:border-amber-400/40 dark:bg-amber-950 dark:text-amber-300",
  skip: "border-dashed border-border bg-transparent text-muted-foreground",
};

function StageIcon({ state }: { state: StageState }) {
  const className = "size-4 shrink-0";
  if (state === "pass") return <Check aria-hidden="true" className={className} />;
  if (state === "fail") return <X aria-hidden="true" className={className} />;
  if (state === "warn") return <TriangleAlert aria-hidden="true" className={className} />;
  if (state === "skip") return <Minus aria-hidden="true" className={className} />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        state === "pending" ? "bg-muted-foreground/40" : "bg-primary",
      )}
    />
  );
}

interface SieveLoaderProps {
  /** null while the check is in flight. */
  result: CheckResult | null;
  className?: string;
}

/**
 * Four sieve stages. While loading they light up in sequence as a visual loader;
 * once the result arrives they settle to their real outcomes.
 */
export function SieveLoader({ result, className }: SieveLoaderProps) {
  const [step, setStep] = useState(0);
  const loading = result === null;

  // The parent remounts this component (via `key`) for every new check, so `step` starts at 0.
  useEffect(() => {
    if (!loading) return;
    const timer = window.setInterval(
      () => setStep((current) => Math.min(current + 1, SIEVE_STAGES.length - 1)),
      STAGE_STEP_MS,
    );
    return () => window.clearInterval(timer);
  }, [loading]);

  const outcomes = result ? stageOutcomes(result) : null;
  const states: StageState[] = SIEVE_STAGES.map((_, index) => {
    if (outcomes) return outcomes[index] ?? "skip";
    if (index < step) return "lit";
    return index === step ? "active" : "pending";
  });

  return (
    <div className={className}>
      {loading && (
        <p role="status" className="sr-only">
          Checking address…
        </p>
      )}
      <ol
        aria-label={loading ? undefined : "Sieve stages"}
        aria-hidden={loading ? true : undefined}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {SIEVE_STAGES.map((label, index) => {
          const state = states[index] ?? "pending";
          return (
            <li
              key={label}
              data-state={state}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors duration-200",
                STATE_STYLE[state],
              )}
            >
              <StageIcon state={state} />
              <span>{label}</span>
              {outcomes && <span className="sr-only">: {OUTCOME_TEXT[state as StageOutcome]}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
