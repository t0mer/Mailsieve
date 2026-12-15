import { Hono } from "hono";
import type { AppEnv } from "../app";
import { requireSession } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import { queryUsage, USAGE_RETENTION_MS, type UsageQuery } from "../lib/usage";

const NO_STORE = { "Cache-Control": "no-store" };
const ID_PATTERN = /^[0-9a-f-]{36}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T/;
const MAX_TOKEN_IDS = 50;
/** Retention plus an hour of slack, so a 90-day preset aligned to whole hours still fits. */
const MAX_RANGE_MS = USAGE_RETENTION_MS + 3600 * 1000;

const invalid = (message: string) => new ApiError("INVALID_REQUEST", message);

function parseTime(value: string | undefined, name: string): number {
  const ms = value && ISO_DATE.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw invalid(`"${name}" must be an ISO-8601 date-time`);
  return ms;
}

export function parseUsageQuery(params: {
  from?: string;
  to?: string;
  tokens?: string;
}): UsageQuery {
  const from = parseTime(params.from, "from");
  const to = parseTime(params.to, "to");
  if (from >= to) throw invalid('"from" must be before "to"');
  if (to - from > MAX_RANGE_MS) throw invalid("The range can be at most 90 days");
  let tokenIds: string[] | null = null;
  if (params.tokens !== undefined) {
    tokenIds = params.tokens.split(",").filter(Boolean);
    if (tokenIds.length > MAX_TOKEN_IDS) throw invalid(`At most ${MAX_TOKEN_IDS} tokens`);
    if (!tokenIds.every((id) => ID_PATTERN.test(id))) throw invalid("Unknown token id format");
  }
  return { from, to, tokenIds };
}

/** Usage is for the signed-in admin only, like token management. */
export const usageRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    await enforceRateLimit(
      c.env.RATE_LIMITER,
      c.req.header("CF-Connecting-IP") ?? "unknown",
      "usage",
    );
    await requireSession(c, "Sign in to see API usage");
    await next();
  })
  .get("/", async (c) => {
    const query = parseUsageQuery({
      from: c.req.query("from"),
      to: c.req.query("to"),
      tokens: c.req.query("tokens"),
    });
    return c.json(await queryUsage(c.env.HISTORY_DB, query), 200, NO_STORE);
  });
