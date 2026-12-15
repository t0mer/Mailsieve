import { Check, ChevronDown, CircleHelp, Copy, Database, RotateCw, X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import type { CheckResult } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { VERDICT_META } from "@/lib/verdict-meta";
import { VerdictBadge } from "./VerdictBadge";

const CHECK_ROWS: readonly { key: keyof CheckResult["checks"]; label: string }[] = [
  { key: "formatValid", label: "Format valid" },
  { key: "mxFound", label: "MX found" },
  { key: "smtpCheck", label: "SMTP check" },
  { key: "catchAll", label: "Catch-all" },
  { key: "role", label: "Role address" },
  { key: "disposable", label: "Disposable" },
  { key: "free", label: "Free provider" },
];

function CheckValue({ value }: { value: boolean | null }) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <CircleHelp aria-hidden="true" className="size-4" />
        Unknown
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      {value ? (
        <Check aria-hidden="true" className="size-4 text-emerald-700 dark:text-emerald-400" />
      ) : (
        <X aria-hidden="true" className="size-4 text-muted-foreground" />
      )}
      {value ? "Yes" : "No"}
    </span>
  );
}

export function ScoreBar({ result }: { result: CheckResult }) {
  if (result.score === null) {
    return <p className="text-sm text-muted-foreground">No score available</p>;
  }
  const percent = Math.round(Math.min(Math.max(result.score, 0), 1) * 100);
  return (
    <div className="flex items-center gap-3">
      <div
        role="meter"
        aria-label="Score"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-200",
            VERDICT_META[result.verdict].bar,
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className="w-12 text-right text-sm font-semibold tabular-nums">{percent}</span>
    </div>
  );
}

interface ResultCardProps {
  result: CheckResult;
  /** Re-runs a check (used for the "did you mean" suggestion and Re-check). */
  onCheck?: (email: string) => void;
  showRecheck?: boolean;
  className?: string;
}

export function ResultCard({ result, onCheck, showRecheck = false, className }: ResultCardProps) {
  const [rawOpen, setRawOpen] = useState(false);
  const scoreId = useId();
  const checksId = useId();
  const json = JSON.stringify(result, null, 2);

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(json);
      toast.success("Result copied as JSON");
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };

  return (
    <Card
      className={cn(
        "rounded-2xl shadow-sm transition-shadow duration-200 hover:shadow-md",
        className,
      )}
    >
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <VerdictBadge verdict={result.verdict} size="lg" />
          {result.cached && (
            <Badge variant="secondary" className="gap-1">
              <Database aria-hidden="true" />
              Cached
            </Badge>
          )}
        </div>
        <p className="text-base font-medium">{result.reason}</p>
        <p className="font-mono text-sm break-all text-muted-foreground">{result.email}</p>
        {result.checkedAs && (
          <p className="text-sm text-muted-foreground">
            Checked as <span className="font-mono break-all">{result.checkedAs}</span>. The +tag was
            removed because the verification service can&apos;t check sub-addresses. Most providers
            deliver tagged mail to this mailbox, but not all of them.
          </p>
        )}
        {result.didYouMean && (
          <p className="text-sm">
            Did you mean{" "}
            {onCheck ? (
              <Button
                variant="link"
                className="h-auto p-0 font-mono text-sm break-all whitespace-normal"
                onClick={() => onCheck(result.didYouMean ?? "")}
              >
                {result.didYouMean}
              </Button>
            ) : (
              <span className="font-mono">{result.didYouMean}</span>
            )}
            ?
          </p>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        <section aria-labelledby={scoreId} className="flex flex-col gap-2">
          <h3 id={scoreId} className="text-sm font-medium text-muted-foreground">
            Score
          </h3>
          <ScoreBar result={result} />
        </section>

        <section aria-labelledby={checksId} className="flex flex-col gap-2">
          <h3 id={checksId} className="text-sm font-medium text-muted-foreground">
            Checks
          </h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {CHECK_ROWS.map(({ key, label }) => (
              <div
                key={key}
                className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5"
              >
                <dt>{label}</dt>
                <dd>
                  <CheckValue value={result.checks[key]} />
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <Collapsible open={rawOpen} onOpenChange={setRawOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-ml-2">
              <ChevronDown
                aria-hidden="true"
                className={cn("transition-transform duration-200", rawOpen && "rotate-180")}
              />
              Raw response
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre
              role="region"
              tabIndex={0}
              aria-label="Raw upstream response"
              className="mt-2 max-h-80 overflow-auto rounded-xl bg-muted p-3 font-mono text-xs leading-relaxed"
            >
              {JSON.stringify(result.raw, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>

      <CardFooter className="flex flex-wrap gap-2 border-t bg-transparent pt-4 pb-4">
        <Button variant="outline" size="sm" onClick={() => void copyJson()}>
          <Copy aria-hidden="true" />
          Copy JSON
        </Button>
        {showRecheck && onCheck && (
          <Button variant="outline" size="sm" onClick={() => onCheck(result.email)}>
            <RotateCw aria-hidden="true" />
            Re-check
          </Button>
        )}
        <span className="ml-auto self-center text-xs text-muted-foreground">
          Checked {new Date(result.checkedAt).toLocaleString()}
        </span>
      </CardFooter>
    </Card>
  );
}
