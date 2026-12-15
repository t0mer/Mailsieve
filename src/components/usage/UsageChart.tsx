import type { UsageToken } from "@shared/types";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MAX_SERIES, OTHER_SERIES, tokenLabel, type Granularity, type TimeRow } from "@/lib/usage";
import { formatCount } from "./format";

interface Series {
  key: string;
  label: string;
  color: string;
}

interface Props {
  rows: TimeRow[];
  tokens: UsageToken[];
  colors: Record<string, string>;
  granularity: Granularity;
}

/** The series the rows carry: picked tokens in creation order, then "Other". */
function seriesFor(rows: TimeRow[], tokens: UsageToken[], colors: Record<string, string>) {
  const columns = new Set(Object.keys(rows[0] ?? {}).filter((k) => k !== "key" && k !== "label"));
  const series: Series[] = tokens
    .filter((t) => columns.has(t.id))
    .map((t) => ({
      key: t.id,
      label: tokenLabel(t),
      color: colors[t.id] ?? "var(--series-other)",
    }));
  if (columns.has(OTHER_SERIES)) {
    series.push({ key: OTHER_SERIES, label: "Other tokens", color: "var(--series-other)" });
  }
  return series.slice(0, MAX_SERIES + 1);
}

const total = (row: TimeRow, series: Series[]) =>
  series.reduce((sum, s) => sum + Number(row[s.key] ?? 0), 0);

export function UsageChart({ rows, tokens, colors, granularity }: Props) {
  const [asTable, setAsTable] = useState(false);
  const series = seriesFor(rows, tokens, colors);
  // Series keys are token ids (UUIDs); colours are set on each bar, so nothing
  // from the server ends up in the chart's generated <style>.
  const config: ChartConfig = Object.fromEntries(series.map((s) => [s.key, { label: s.label }]));
  const unit = granularity === "hour" ? "hour" : "day";

  return (
    <section
      aria-labelledby="usage-chart-title"
      className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="usage-chart-title" className="font-semibold">
            Calls over time
          </h2>
          <p className="text-sm text-muted-foreground">Calls per {unit}, stacked by token</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={asTable}
          aria-controls="usage-chart-body"
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Show as chart" : "Show as table"}
        </Button>
      </div>
      <div id="usage-chart-body" className="mt-4">
        {asTable ? (
          <div className="max-h-96 overflow-auto rounded-xl border">
            <Table>
              <TableCaption className="sr-only">Calls over time</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  {series.map((s) => (
                    <TableHead key={s.key} className="text-right">
                      {s.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="whitespace-nowrap">{row.label}</TableCell>
                    {series.map((s) => (
                      <TableCell key={s.key} className="text-right tabular-nums">
                        {formatCount(Number(row[s.key] ?? 0))}
                      </TableCell>
                    ))}
                    <TableCell className="text-right tabular-nums">
                      {formatCount(total(row, series))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <ChartContainer
            config={config}
            className="aspect-auto h-64 w-full"
            role="img"
            aria-label={`Calls per ${unit}, stacked by token. Use "Show as table" for the numbers.`}
          >
            <BarChart data={rows} margin={{ left: 0, right: 8, top: 8 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {series.length > 1 && (
                <ChartLegend content={<ChartLegendContent className="flex-wrap gap-y-1" />} />
              )}
              {series.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  stackId="calls"
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth={1}
                  maxBarSize={24}
                  radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ChartContainer>
        )}
      </div>
    </section>
  );
}
