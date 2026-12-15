import { Hono } from "hono";
import type { CheckResult } from "@shared/types";
import type { AppContext, AppEnv } from "../app";
import { identifyCaller, unauthorized } from "../lib/auth";
import { readCachedResult, writeCachedResult } from "../lib/cache";
import { cacheTtl, secretTtl } from "../lib/config";
import { saveCheck } from "../lib/history";
import { ApiError } from "../lib/errors";
import { maskEmail } from "../lib/log";
import { enforceRateLimit } from "../lib/ratelimit";
import { trackUsage } from "../lib/usage";
import { isSameOriginBrowser, readJsonObject } from "../lib/request";
import { assertSupported, toCheckResult } from "../lib/result";
import { parseEmail, parseFresh, stripSubaddress } from "../lib/validate";
import { mailboxlayer } from "../upstream/mailboxlayer";
import type { Provider } from "../upstream/provider";

export async function runCheck(
  c: AppContext,
  email: string,
  fresh: boolean,
  provider: Provider = mailboxlayer,
): Promise<CheckResult> {
  const log = c.get("log");
  const ttl = cacheTtl(c.env);
  // Upstream is asked about the base mailbox; the caller still sees their own spelling.
  const target = stripSubaddress(email);
  const respond = async (result: CheckResult): Promise<CheckResult> => {
    const out: CheckResult =
      target === email ? { ...result, email } : { ...result, email, checkedAs: target };
    // Tells the dashboard whether this check reached History (a stale session doesn't).
    c.header("X-Mailsieve-Saved", (await remember(c, out)) ? "true" : "false");
    c.set("checkResult", out);
    return out;
  };

  if (ttl > 0 && !fresh) {
    const hit = await readCachedResult(target);
    log.info("cache", { email: maskEmail(target), cache: hit ? "hit" : "miss" });
    if (hit) return respond(hit);
  }

  const raw = await provider.check(target, { secretTtlSeconds: secretTtl(c.env), log });
  assertSupported(target, raw);
  const result = toCheckResult(target, raw, new Date());
  log.info("check complete", { email: maskEmail(target), verdict: result.verdict, fresh });

  // Only successful results are cached (under the base address); errors were thrown above.
  c.executionCtx.waitUntil(
    writeCachedResult(target, result, ttl).catch((err: unknown) =>
      log.warn("cache write failed", { error: String(err) }),
    ),
  );
  return respond(result);
}

/**
 * Saves a successful check for signed-in and API-token callers and returns
 * whether it was saved; anonymous checks are not kept. Awaited (not waitUntil) so a History reload right after
 * the response already sees the entry. A failed save never fails the check.
 */
async function remember(c: AppContext, result: CheckResult): Promise<boolean> {
  const caller = c.get("caller");
  if (caller !== "session" && caller !== "token") return false;
  try {
    await saveCheck(c.env.HISTORY_DB, result, caller === "token" ? "api" : "web");
    return true;
  } catch (err) {
    c.get("log").warn("history save failed", { error: String(err) });
    return false;
  }
}

async function readJsonBody(c: AppContext): Promise<Record<string, unknown>> {
  const body = await readJsonObject(c);
  if (body) return body;
  throw new ApiError("INVALID_EMAIL", 'Request body must be JSON like { "email": "…" }');
}

export const checkRoutes = new Hono<AppEnv>()
  .use(trackUsage("check"))
  // Rate limit first so failed bearer-token guesses are throttled too.
  .use(async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    await enforceRateLimit(c.env.RATE_LIMITER, c.req.header("CF-Connecting-IP") ?? "unknown");
    const caller = await identifyCaller(c);
    // API clients need a token; only the dashboard's own Check page may check signed out.
    if (caller === "anonymous" && !isSameOriginBrowser(c)) {
      throw unauthorized("An API token is required");
    }
    c.set("caller", caller);
    await next();
  })
  // Reached only when CORS is off (the CORS middleware answers preflights).
  .options("/", (c) => c.body(null, 204, { Allow: "GET, POST, OPTIONS" }))
  .get("/", async (c) => {
    const email = parseEmail(c.req.query("email"));
    return c.json(await runCheck(c, email, parseFresh(c.req.query("fresh"))));
  })
  .post("/", async (c) => {
    const body = await readJsonBody(c);
    const email = parseEmail(body.email);
    return c.json(await runCheck(c, email, parseFresh(body.fresh)));
  });
