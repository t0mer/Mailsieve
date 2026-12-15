import { CircleAlert, Clock, Download, FileJson, Loader2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { CheckResult, Verdict } from "@shared/types";
import { NativeSelect } from "@/components/NativeSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { VerdictBadge } from "@/components/VerdictBadge";
import type { BulkItem } from "@/hooks/useBulkRunner";
import { TABLET_UP_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { exportResults } from "@/lib/export";
import { formatScore } from "@/lib/format";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/verdict-meta";

type Filter = Verdict | "all" | "error" | "pending";
type Sort = "input" | "email" | "verdict" | "score";

const FILTERS = new Set<string>(["all", "error", "pending", ...VERDICT_ORDER]);
const SORTS = new Set<string>(["input", "email", "verdict", "score"]);

function StatusCell({ item }: { item: BulkItem }) {
  if (item.status === "done" && item.result) return <VerdictBadge verdict={item.result.verdict} />;
  if (item.status === "running") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
        Checking…
      </span>
    );
  }
  if (item.status === "error") {
    return (
      <span className="inline-flex flex-col gap-0.5">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-red-700/20 ring-inset dark:bg-red-950 dark:text-red-300 dark:ring-red-400/30">
          <CircleAlert aria-hidden="true" className="size-3.5" />
          Error
        </span>
        <span className="text-xs text-muted-foreground">{item.error}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Clock aria-hidden="true" className="size-3.5" />
      Queued
    </span>
  );
}

function cachedText(item: BulkItem): string {
  return item.result ? (item.result.cached ? "Yes" : "No") : "—";
}

export function BulkResults({ items }: { items: BulkItem[] }) {
  const isTabletUp = useMediaQuery(TABLET_UP_QUERY);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("input");
  const ids = { filter: useId(), sort: useId() };

  const counts = useMemo(() => {
    const byVerdict = Object.fromEntries(VERDICT_ORDER.map((v) => [v, 0])) as Record<
      Verdict,
      number
    >;
    let errors = 0;
    for (const item of items) {
      if (item.result) byVerdict[item.result.verdict] += 1;
      else if (item.status === "error") errors += 1;
    }
    return { byVerdict, errors };
  }, [items]);

  const rows = useMemo(() => {
    const indexed = items.map((item, index) => ({ item, index }));
    const filtered = indexed.filter(({ item }) => {
      if (filter === "all") return true;
      if (filter === "error") return item.status === "error";
      if (filter === "pending") return item.status === "pending" || item.status === "running";
      return item.result?.verdict === filter;
    });
    const verdictRank = (item: BulkItem) =>
      item.result ? VERDICT_ORDER.indexOf(item.result.verdict) : VERDICT_ORDER.length;
    return filtered.sort((a, b) => {
      if (sort === "email") return a.item.email.localeCompare(b.item.email);
      if (sort === "verdict") return verdictRank(a.item) - verdictRank(b.item) || a.index - b.index;
      if (sort === "score")
        return (b.item.result?.score ?? -1) - (a.item.result?.score ?? -1) || a.index - b.index;
      return a.index - b.index;
    });
  }, [items, filter, sort]);

  const results = items.flatMap((item) =>
    item.result ? [item.result] : [],
  ) satisfies CheckResult[];

  return (
    <section aria-labelledby="bulk-results-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bulk-results-heading" className="text-base font-semibold">
          Results
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={results.length === 0}
            onClick={() => exportResults(results, "csv", "mailsieve-bulk")}
          >
            <Download aria-hidden="true" />
            Export CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={results.length === 0}
            onClick={() => exportResults(results, "json", "mailsieve-bulk")}
          >
            <FileJson aria-hidden="true" />
            Export JSON
          </Button>
        </div>
      </div>

      <ul aria-label="Summary by verdict" className="flex flex-wrap gap-2">
        {VERDICT_ORDER.filter((v) => counts.byVerdict[v] > 0).map((v) => (
          <li key={v} className="inline-flex items-center gap-1.5">
            <VerdictBadge verdict={v} />
            <span className="text-sm font-semibold tabular-nums">{counts.byVerdict[v]}</span>
          </li>
        ))}
        {counts.errors > 0 && (
          <li className="inline-flex items-center gap-1.5 text-sm">
            <CircleAlert aria-hidden="true" className="size-4 text-destructive" />
            Errors <span className="font-semibold tabular-nums">{counts.errors}</span>
          </li>
        )}
      </ul>

      <div className="grid gap-3 sm:grid-cols-2 md:max-w-md">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.filter}>Show</Label>
          <NativeSelect
            id={ids.filter}
            value={filter}
            onChange={(e) =>
              setFilter(FILTERS.has(e.target.value) ? (e.target.value as Filter) : "all")
            }
          >
            <option value="all">All rows</option>
            {VERDICT_ORDER.map((v) => (
              <option key={v} value={v}>
                {VERDICT_META[v].label}
              </option>
            ))}
            <option value="error">Errors</option>
            <option value="pending">Not checked yet</option>
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.sort}>Sort by</Label>
          <NativeSelect
            id={ids.sort}
            value={sort}
            onChange={(e) =>
              setSort(SORTS.has(e.target.value) ? (e.target.value as Sort) : "input")
            }
          >
            <option value="input">Input order</option>
            <option value="email">Email (A–Z)</option>
            <option value="verdict">Verdict</option>
            <option value="score">Score (high to low)</option>
          </NativeSelect>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rows match this filter.</p>
      ) : isTabletUp ? (
        <Card className="rounded-2xl py-0 shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 pl-4 text-right">#</TableHead>
                <TableHead className="w-full">Email</TableHead>
                <TableHead>Verdict</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="pr-4">Cached</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ item, index }) => (
                <TableRow key={`${index}-${item.email}`}>
                  <TableCell className="pl-4 text-right text-muted-foreground tabular-nums">
                    {index + 1}
                  </TableCell>
                  <TableCell className="max-w-0 truncate font-mono" title={item.email}>
                    {item.email}
                    {item.result?.checkedAs && (
                      <span className="block truncate font-sans text-xs text-muted-foreground">
                        Checked as {item.result.checkedAs}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <StatusCell item={item} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatScore(item.result?.score ?? null)}
                  </TableCell>
                  <TableCell className="pr-4">{cachedText(item)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <ul aria-label="Bulk results" className="flex flex-col gap-2">
          {rows.map(({ item, index }) => (
            <li key={`${index}-${item.email}`}>
              <Card size="sm" className="rounded-2xl shadow-sm">
                <CardContent className="flex flex-col gap-2">
                  <p className="font-mono text-sm break-all">{item.email}</p>
                  {item.result?.checkedAs && (
                    <p className="text-xs break-all text-muted-foreground">
                      Checked as {item.result.checkedAs}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <StatusCell item={item} />
                    {item.result && <span>Score {formatScore(item.result.score)}</span>}
                    {item.result && <span>Cached {cachedText(item)}</span>}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
