import type { UsageSummary } from "@/lib/usage";
import { formatCount, formatPercent } from "./format";

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div role="group" aria-label={label} className="rounded-2xl border bg-card p-4 shadow-sm">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export function UsageTiles({ summary }: { summary: UsageSummary }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Calls" value={formatCount(summary.calls)} hint="With an API token" />
      <Tile
        label="Success rate"
        value={formatPercent(summary.okRate)}
        hint="Calls without an error"
      />
      <Tile
        label="Errors"
        value={formatCount(summary.errors)}
        hint="Calls that returned an error"
      />
      <Tile
        label="Cache hits"
        value={formatPercent(summary.cacheRate)}
        hint="Successful checks served from cache"
      />
    </div>
  );
}
