import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { BULK_MAX, type ParsedEmails } from "@/lib/parse-emails";

const SHOW_INVALID = 50;

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-xl border px-3 py-2",
        tone === "warn" &&
          value > 0 &&
          "border-amber-600/40 bg-amber-50 dark:border-amber-400/30 dark:bg-amber-950/40",
      )}
    >
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Pre-flight counts plus the list of rows that will be skipped. */
export function BulkSummary({ parsed }: { parsed: ParsedEmails }) {
  const [open, setOpen] = useState(false);
  if (parsed.total === 0) return null;

  return (
    <section aria-label="Pre-flight check" className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Total" value={parsed.total} />
        <Stat label="Valid" value={parsed.valid.length} />
        <Stat label="Invalid" value={parsed.invalid.length} tone="warn" />
        <Stat label="Duplicates" value={parsed.duplicates} />
      </dl>
      {parsed.overLimit > 0 && (
        <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
          Only the first {BULK_MAX} valid addresses will be checked; {parsed.overLimit} more are
          skipped.
        </p>
      )}
      {parsed.invalid.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-ml-2">
              <ChevronDown
                aria-hidden="true"
                className={cn("transition-transform duration-200", open && "rotate-180")}
              />
              {parsed.invalid.length} invalid {parsed.invalid.length === 1 ? "entry" : "entries"}{" "}
              will be skipped
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 flex flex-col gap-1 rounded-xl bg-muted p-3 font-mono text-xs break-all">
              {parsed.invalid.slice(0, SHOW_INVALID).map((token) => (
                <li key={token}>{token}</li>
              ))}
              {parsed.invalid.length > SHOW_INVALID && (
                <li className="font-sans text-muted-foreground">
                  …and {parsed.invalid.length - SHOW_INVALID} more
                </li>
              )}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
