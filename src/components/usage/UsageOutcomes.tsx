import type { UsageOutcome } from "@shared/types";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount, formatPercent } from "./format";

const LABELS: Partial<Record<UsageOutcome, string>> = {
  ok: "Success",
  INVALID_EMAIL: "Invalid address",
  INVALID_REQUEST: "Invalid request",
  UNSUPPORTED_ADDRESS: "Unsupported address",
  NOT_FOUND: "Not found",
  FORBIDDEN: "Cross-site request refused",
  UPSTREAM_ERROR: "Upstream error",
  UPSTREAM_TIMEOUT: "Upstream timeout",
  UPSTREAM_SECRET: "Upstream secret unavailable",
  INTERNAL: "Internal error",
};

export function UsageOutcomes({
  outcomes,
}: {
  outcomes: { outcome: UsageOutcome; calls: number }[];
}) {
  const all = outcomes.reduce((sum, o) => sum + o.calls, 0);
  return (
    <section
      aria-labelledby="usage-outcomes-title"
      className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm"
    >
      <h2 id="usage-outcomes-title" className="font-semibold">
        Outcomes
      </h2>
      <Table className="mt-3">
        <TableCaption className="sr-only">Outcomes</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Outcome</TableHead>
            <TableHead className="text-right">Calls</TableHead>
            <TableHead className="text-right">Share</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {outcomes.map((o) => (
            <TableRow key={o.outcome}>
              <TableCell>
                <span className="block">{LABELS[o.outcome] ?? o.outcome}</span>
                {o.outcome !== "ok" && (
                  <code className="font-mono text-xs text-muted-foreground">{o.outcome}</code>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatCount(o.calls)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPercent(all ? o.calls / all : null)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
