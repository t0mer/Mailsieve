import type { UsageEndpoint, UsageOutcome, UsageReport, UsageToken } from "@shared/types";

export type RangePreset = "24h" | "7d" | "30d" | "90d" | "custom";
export type UsageKind = "check" | "history" | "all";
export type Granularity = "hour" | "day";

/** Dashboard filters; they live in the URL so a view can be bookmarked. */
export interface UsageFilters {
  range: RangePreset;
  /** YYYY-MM-DD, custom range only. */
  from?: string;
  to?: string;
  /** Token ids; null means all tokens. */
  tokens: string[] | null;
  kind: UsageKind;
}

export interface TimeRange {
  from: Date;
  to: Date;
}

/** Categorical colour slots (see --series-N in index.css); later tokens fold into "Other". */
export const MAX_SERIES = 8;
export const OTHER_SERIES = "other";
export const MAX_RANGE_DAYS = 90;

const PRESETS: readonly RangePreset[] = ["24h", "7d", "30d", "90d", "custom"];
const KINDS: readonly UsageKind[] = ["check", "history", "all"];
const PRESET_DAYS: Partial<Record<RangePreset, number>> = { "7d": 7, "30d": 30, "90d": 90 };
const HOUR_MS = 3_600_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseFilters(params: URLSearchParams): UsageFilters {
  const range = PRESETS.find((p) => p === params.get("range")) ?? "7d";
  const kind = KINDS.find((k) => k === params.get("kind")) ?? "check";
  const ids = (params.get("tokens") ?? "").split(",").filter(Boolean);
  const filters: UsageFilters = { range, tokens: ids.length ? ids : null, kind };
  if (range === "custom") {
    const from = params.get("from");
    const to = params.get("to");
    if (from) filters.from = from;
    if (to) filters.to = to;
  }
  return filters;
}

export function filtersToParams(f: UsageFilters): URLSearchParams {
  const params = new URLSearchParams({ view: "usage", range: f.range });
  if (f.range === "custom") {
    if (f.from) params.set("from", f.from);
    if (f.to) params.set("to", f.to);
  }
  if (f.tokens?.length) params.set("tokens", f.tokens.join(","));
  if (f.kind !== "check") params.set("kind", f.kind);
  return params;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfHour = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours());

function parseDay(value: string | undefined): Date | null {
  const m = value ? DATE_ONLY.exec(value) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const date = new Date(y, mo, d);
  return date.getFullYear() === y && date.getMonth() === mo && date.getDate() === d ? date : null;
}

/** The time range a filter covers, in the browser's time zone, or why it is invalid. */
export function resolveRange(f: UsageFilters, now: Date): TimeRange | { error: string } {
  if (f.range === "24h") return { from: new Date(now.getTime() - 24 * HOUR_MS), to: now };
  const days = PRESET_DAYS[f.range];
  if (days) return { from: addDays(startOfDay(now), 1 - days), to: now };

  const from = parseDay(f.from);
  const to = parseDay(f.to);
  if (!from || !to) return { error: "Enter dates as YYYY-MM-DD" };
  if (from > to) return { error: "Start date must be before the end date" };
  const end = addDays(to, 1);
  if (Math.round((end.getTime() - from.getTime()) / (24 * HOUR_MS)) > MAX_RANGE_DAYS) {
    return { error: `Pick a range of ${MAX_RANGE_DAYS} days or less` };
  }
  return { from, to: end };
}

export function granularity(from: Date, to: Date): Granularity {
  return to.getTime() - from.getTime() <= 48 * HOUR_MS ? "hour" : "day";
}

const matchesKind = (endpoint: UsageEndpoint, kind: UsageKind) =>
  kind === "all" || endpoint === kind;
const pickedTokens = (report: UsageReport, f: UsageFilters) =>
  f.tokens ? report.tokens.filter((t) => f.tokens?.includes(t.id)) : report.tokens;
const buckets = (report: UsageReport, f: UsageFilters) =>
  report.buckets.filter(
    (b) => matchesKind(b.endpoint, f.kind) && (!f.tokens || f.tokens.includes(b.tokenId)),
  );

/** Series key for a token: its id, or "other" past the palette. */
function seriesKeys(tokens: UsageToken[]): Map<string, string> {
  return new Map(tokens.map((t, i) => [t.id, i < MAX_SERIES ? t.id : OTHER_SERIES]));
}

export type TimeRow = { key: string; label: string } & Record<string, number | string>;

function slotLabel(d: Date, gran: Granularity): string {
  const opts: Intl.DateTimeFormatOptions =
    gran === "hour"
      ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "numeric" };
  return new Intl.DateTimeFormat(undefined, opts).format(d);
}

/** Calls per local hour or day across the whole range (zero-filled), one column per token. */
export function seriesByTime(report: UsageReport, f: UsageFilters, range: TimeRange): TimeRow[] {
  const gran = granularity(range.from, range.to);
  const tokens = pickedTokens(report, f);
  const keyOf = seriesKeys(report.tokens);
  const columns = [...new Set(tokens.map((t) => keyOf.get(t.id) ?? OTHER_SERIES))];
  const slotOf = (d: Date) => (gran === "hour" ? startOfHour(d) : startOfDay(d));

  const rows = new Map<string, TimeRow>();
  let t = slotOf(range.from);
  while (t < range.to) {
    const row: TimeRow = { key: t.toISOString(), label: slotLabel(t, gran) };
    for (const c of columns) row[c] = 0;
    rows.set(row.key, row);
    t = gran === "hour" ? new Date(t.getTime() + HOUR_MS) : addDays(t, 1);
  }
  for (const b of buckets(report, f)) {
    const row = rows.get(slotOf(new Date(b.hour)).toISOString());
    const column = keyOf.get(b.tokenId);
    if (!row || !column) continue;
    row[column] = Number(row[column] ?? 0) + b.calls;
  }
  return [...rows.values()];
}

export interface UsageSummary {
  calls: number;
  ok: number;
  errors: number;
  cached: number;
  /** Share of calls that succeeded; null without calls. */
  okRate: number | null;
  /** Share of successful checks answered from cache; null without any. */
  cacheRate: number | null;
}

export function summary(report: UsageReport, f: UsageFilters): UsageSummary {
  const s = { calls: 0, ok: 0, errors: 0, cached: 0 };
  let okChecks = 0;
  for (const b of buckets(report, f)) {
    s.calls += b.calls;
    s.ok += b.ok;
    s.errors += b.errors;
    s.cached += b.cached;
    if (b.endpoint === "check") okChecks += b.ok;
  }
  return {
    ...s,
    okRate: s.calls ? s.ok / s.calls : null,
    cacheRate: okChecks ? s.cached / okChecks : null,
  };
}

export interface TokenUsage {
  token: UsageToken;
  calls: number;
  ok: number;
  errors: number;
  /** Share of all filtered calls (0 when there are none). */
  share: number;
}

/** Picked tokens, most calls first. */
export function byToken(report: UsageReport, f: UsageFilters): TokenUsage[] {
  const totals = new Map<string, { calls: number; ok: number; errors: number }>();
  let all = 0;
  for (const b of buckets(report, f)) {
    const t = totals.get(b.tokenId) ?? { calls: 0, ok: 0, errors: 0 };
    t.calls += b.calls;
    t.ok += b.ok;
    t.errors += b.errors;
    totals.set(b.tokenId, t);
    all += b.calls;
  }
  return pickedTokens(report, f)
    .map((token) => {
      const t = totals.get(token.id) ?? { calls: 0, ok: 0, errors: 0 };
      return { token, ...t, share: all ? t.calls / all : 0 };
    })
    .sort((a, b) => b.calls - a.calls || a.token.name.localeCompare(b.token.name));
}

export function outcomeTotals(
  report: UsageReport,
  f: UsageFilters,
): { outcome: UsageOutcome; calls: number }[] {
  const totals = new Map<UsageOutcome, number>();
  for (const o of report.outcomes) {
    if (!matchesKind(o.endpoint, f.kind) || (f.tokens && !f.tokens.includes(o.tokenId))) continue;
    totals.set(o.outcome, (totals.get(o.outcome) ?? 0) + o.calls);
  }
  return [...totals]
    .map(([outcome, calls]) => ({ outcome, calls }))
    .sort((a, b) => b.calls - a.calls);
}

/**
 * A colour per token in creation order (the report lists tokens that way), so a
 * token keeps its colour whatever is filtered or how it ranks.
 */
export function tokenColors(tokens: UsageToken[]): Record<string, string> {
  return Object.fromEntries(
    tokens.map((t, i) => [t.id, i < MAX_SERIES ? `var(--series-${i + 1})` : "var(--series-other)"]),
  );
}

/** A token's display name; revoked tokens say so. */
export const tokenLabel = (t: UsageToken) => (t.revoked ? `${t.name} (revoked)` : t.name);
