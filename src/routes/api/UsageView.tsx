import { BarChart3, KeyRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { UsageByToken } from "@/components/usage/UsageByToken";
import { UsageChart } from "@/components/usage/UsageChart";
import { UsageFiltersBar } from "@/components/usage/UsageFilters";
import { UsageOutcomes } from "@/components/usage/UsageOutcomes";
import { UsageTiles } from "@/components/usage/UsageTiles";
import { useUsage } from "@/hooks/useUsage";
import { friendlyError } from "@/lib/error-copy";
import {
  byToken,
  filtersToParams,
  granularity,
  outcomeTotals,
  parseFilters,
  resolveRange,
  seriesByTime,
  summary,
  tokenColors,
  type UsageFilters,
} from "@/lib/usage";

/** API usage per token (GET /api/usage): filters live in the URL so views can be bookmarked. */
export default function UsageView() {
  const [params, setParams] = useSearchParams();
  const filters = parseFilters(params);
  // Only the range needs the server: token and call-type filters work on the loaded report.
  const { range: preset, from: fromDay, to: toDay } = filters;
  const [attempt, setAttempt] = useState(0);

  // Presets end "now": resolve once per filter change (or retry), not on every render.
  const resolved = useMemo(() => {
    void attempt; // a retry re-reads the clock
    return resolveRange(
      { range: preset, from: fromDay, to: toDay, tokens: null, kind: "check" },
      new Date(),
    );
  }, [preset, fromDay, toDay, attempt]);
  // Preset ranges end "now", so they refresh every minute like the app's other live data.
  const isPreset = filters.range !== "custom";
  useEffect(() => {
    if (!isPreset) return;
    const id = setInterval(() => setAttempt((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [isPreset]);
  const range = "error" in resolved ? null : resolved;
  const rangeError = "error" in resolved ? resolved.error : null;
  // Token and kind filters are applied in the browser, so changing them needs no request.
  const { state, previous, reload } = useUsage(range, null);

  const update = (next: UsageFilters) => setParams(filtersToParams(next), { replace: true });
  const retry = () => {
    setAttempt((n) => n + 1);
    reload();
  };

  // While a new range loads, keep showing the last report (dimmed) instead of a skeleton.
  const shown =
    state.status === "ready" ? state.report : state.status === "loading" ? previous : null;
  const refreshing = state.status === "loading" && !!previous;
  const tokens = shown?.tokens ?? [];
  const bar = (
    <UsageFiltersBar filters={filters} tokens={tokens} rangeError={rangeError} onChange={update} />
  );

  if (rangeError) return bar;
  if (state.status === "loading" && !shown) {
    return (
      <div className="flex flex-col gap-4">
        {bar}
        <LoadingState label="Loading API usage…" rows={3} />
      </div>
    );
  }
  if (state.status === "error") {
    const copy = friendlyError(state.error);
    return (
      <div className="flex flex-col gap-4">
        {bar}
        <ErrorState title="Couldn't load API usage" message={copy.message} onRetry={retry} />
      </div>
    );
  }

  if (!shown) return bar;
  const data = shown;
  if (data.tokens.length === 0) {
    // Revoked tokens only show up when they have calls in range, so keep the
    // filters: a longer range can still reach their history.
    return (
      <div className="flex flex-col gap-4">
        {bar}
        <EmptyState
          icon={KeyRound}
          title="No tokens to show"
          description="There are no active API tokens, and no revoked token made calls in this range. Generate a token in Settings, or pick a longer range."
          action={
            <Button asChild>
              <Link to="/settings">Generate a token</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const colors = tokenColors(data.tokens);
  const totals = summary(data, filters);
  const ranking = byToken(data, filters);
  const picked = filters.tokens
    ? data.tokens.filter((t) => filters.tokens?.includes(t.id))
    : data.tokens;

  return (
    <div className="flex flex-col gap-4">
      {bar}
      <div
        aria-busy={refreshing}
        className={
          refreshing ? "flex flex-col gap-4 opacity-60 transition-opacity" : "flex flex-col gap-4"
        }
      >
        <UsageTiles summary={totals} />
        {totals.calls === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No API calls in this range"
            description="Calls made with an API token show up here. Try a longer range, other tokens or all calls."
          />
        ) : (
          <>
            <UsageChart
              rows={seriesByTime(data, filters, range ?? { from: new Date(), to: new Date() })}
              tokens={picked}
              colors={colors}
              granularity={range ? granularity(range.from, range.to) : "day"}
            />
            <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
              <UsageByToken usage={ranking} colors={colors} />
              <UsageOutcomes outcomes={outcomeTotals(data, filters)} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
