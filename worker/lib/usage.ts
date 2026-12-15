import type { MiddlewareHandler } from "hono";
import type {
  UsageBucket,
  UsageEndpoint,
  UsageOutcome,
  UsageOutcomeCount,
  UsageReport,
  UsageToken,
  Verdict,
} from "@shared/types";
import type { AppEnv } from "../app";
import { ensureSchema } from "./db";
import { ApiError, UpstreamError } from "./errors";

/** Usage rows are kept this long. */
export const USAGE_RETENTION_MS = 90 * 24 * 3600 * 1000;
const PRUNE_EVERY_MS = 3600 * 1000;

export interface UsageRecord {
  tokenId: string;
  endpoint: UsageEndpoint;
  outcome: UsageOutcome;
  verdict: Verdict | null;
  cached: boolean | null;
}

export async function recordUsage(
  db: D1Database,
  row: UsageRecord,
  now = Date.now(),
): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare(
      "INSERT INTO api_usage (id, token_id, ts, endpoint, outcome, verdict, cached) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      crypto.randomUUID(),
      row.tokenId,
      now,
      row.endpoint,
      row.outcome,
      row.verdict,
      row.cached === null ? null : row.cached ? 1 : 0,
    )
    .run();
}

export async function pruneUsage(db: D1Database, now = Date.now()): Promise<void> {
  await db
    .prepare("DELETE FROM api_usage WHERE ts < ?")
    .bind(now - USAGE_RETENTION_MS)
    .run();
}

// Per isolate: pruning is a write too, so it runs at most once an hour (free D1 plan).
let lastPrune = 0;
function pruneDue(now: number): boolean {
  if (now - lastPrune < PRUNE_EVERY_MS) return false;
  lastPrune = now;
  return true;
}

/** Makes the next recorded call prune again (tests). */
export function resetPruneClock(): void {
  lastPrune = 0;
}

function outcomeOf(err: Error | undefined): UsageOutcome {
  if (!err) return "ok";
  if (err instanceof ApiError) return err.code;
  if (err instanceof UpstreamError) return err.toApiError().code;
  return "INTERNAL";
}

/**
 * Records one usage row per request made with a valid API token, after the
 * response is ready. Register it before the route's auth middleware, which
 * sets `caller` and `tokenId`. Best-effort: a failed write is only logged.
 */
export function trackUsage(endpoint: UsageEndpoint): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    const tokenId = c.get("tokenId");
    if (c.get("caller") !== "token" || !tokenId) return;
    const result = c.get("checkResult");
    const outcome = outcomeOf(c.error);
    const row: UsageRecord = {
      tokenId,
      endpoint,
      outcome,
      verdict: outcome === "ok" ? (result?.verdict ?? null) : null,
      cached: outcome === "ok" && result ? result.cached : null,
    };
    const db = c.env.HISTORY_DB;
    const log = c.get("log");
    const now = Date.now();
    const work = async () => {
      await recordUsage(db, row, now);
      if (pruneDue(now)) await pruneUsage(db, now);
    };
    c.executionCtx.waitUntil(
      work().catch((err: unknown) => log.warn("usage write failed", { error: String(err) })),
    );
  };
}

export interface UsageQuery {
  from: number;
  to: number;
  /** Only these tokens' calls; null means all. */
  tokenIds: string[] | null;
}

const HOUR_MS = 3600 * 1000;

/**
 * Hourly UTC totals for [from, to), plus every token the dashboard can filter by.
 * The usage rows are read once (D1 bills rows read): buckets, outcomes and the
 * revoked tokens worth listing are all derived from that one grouped scan.
 */
export async function queryUsage(db: D1Database, q: UsageQuery): Promise<UsageReport> {
  await ensureSchema(db);
  const ids = q.tokenIds;
  const tokenFilter = ids ? ` AND token_id IN (${ids.map(() => "?").join(", ")})` : "";
  const unfiltered = !ids;

  const [grouped, tokenRows] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT (ts / ${HOUR_MS}) * ${HOUR_MS} AS hour, token_id, endpoint, outcome,
                COUNT(*) AS calls, SUM(COALESCE(cached, 0)) AS cached
           FROM api_usage WHERE ts >= ? AND ts < ?${tokenFilter}
          GROUP BY hour, token_id, endpoint, outcome`,
      )
      .bind(q.from, q.to, ...(ids ?? [])),
    db.prepare(
      "SELECT id, name, prefix, created_at, last_used_at, revoked_at FROM api_tokens ORDER BY created_at, rowid",
    ),
  ]);

  const num = (v: unknown) => Number(v ?? 0);
  const iso = (v: unknown) => new Date(num(v)).toISOString();
  const buckets = new Map<string, UsageBucket>();
  const outcomes = new Map<string, UsageOutcomeCount>();
  const withUsage = new Set<string>();
  for (const r of grouped?.results ?? []) {
    const tokenId = String(r.token_id);
    const endpoint = r.endpoint as UsageEndpoint;
    const outcome = r.outcome as UsageOutcome;
    const calls = num(r.calls);
    withUsage.add(tokenId);

    const hour = iso(r.hour);
    const bKey = `${hour}|${tokenId}|${endpoint}`;
    const b = buckets.get(bKey) ?? {
      hour,
      tokenId,
      endpoint,
      calls: 0,
      ok: 0,
      errors: 0,
      cached: 0,
    };
    b.calls += calls;
    if (outcome === "ok") b.ok += calls;
    else b.errors += calls;
    b.cached += num(r.cached);
    buckets.set(bKey, b);

    const oKey = `${tokenId}|${endpoint}|${outcome}`;
    const o = outcomes.get(oKey) ?? { tokenId, endpoint, outcome, calls: 0 };
    o.calls += calls;
    outcomes.set(oKey, o);
  }

  // Active tokens, plus revoked ones with usage in range. With a token filter the
  // scan only saw the picked tokens, so keep every revoked one that was picked.
  const tokens = (tokenRows?.results ?? [])
    .filter(
      (r) =>
        r.revoked_at === null ||
        withUsage.has(String(r.id)) ||
        (!unfiltered && ids.includes(String(r.id))),
    )
    .map((r): UsageToken => ({
      id: String(r.id),
      name: String(r.name),
      prefix: String(r.prefix),
      revoked: r.revoked_at !== null,
      createdAt: iso(r.created_at),
      lastUsedAt: r.last_used_at === null ? null : iso(r.last_used_at),
    }));

  const byHour = (a: UsageBucket, b: UsageBucket) =>
    a.hour.localeCompare(b.hour) ||
    a.tokenId.localeCompare(b.tokenId) ||
    a.endpoint.localeCompare(b.endpoint);
  return {
    from: new Date(q.from).toISOString(),
    to: new Date(q.to).toISOString(),
    tokens,
    buckets: [...buckets.values()].sort(byHour),
    outcomes: [...outcomes.values()].sort(
      (a, b) => b.calls - a.calls || a.outcome.localeCompare(b.outcome),
    ),
  };
}
