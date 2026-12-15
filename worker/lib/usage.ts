import type { MiddlewareHandler } from "hono";
import type { UsageEndpoint, UsageOutcome, Verdict } from "@shared/types";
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
