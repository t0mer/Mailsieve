import { Hono } from "hono";
import type { CheckResult } from "@shared/types";
import type { AppContext, AppEnv } from "../app";
import { requireBearer } from "../lib/auth";
import { readCachedResult, writeCachedResult } from "../lib/cache";
import { cacheTtl, secretTtl } from "../lib/config";
import { ApiError } from "../lib/errors";
import { maskEmail } from "../lib/log";
import { enforceRateLimit } from "../lib/ratelimit";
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
  const respond = (result: CheckResult): CheckResult =>
    target === email ? { ...result, email } : { ...result, email, checkedAs: target };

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

async function readJsonBody(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await c.req.json();
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new ApiError("INVALID_EMAIL", 'Request body must be JSON like { "email": "…" }');
}

export const checkRoutes = new Hono<AppEnv>()
  // Rate limit first so failed bearer-token guesses are throttled too.
  .use(async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    await enforceRateLimit(c.env.RATE_LIMITER, c.req.header("CF-Connecting-IP") ?? "unknown");
    requireBearer(c.req.header("Authorization"), c.env.API_TOKEN);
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
