import { Hono } from "hono";
import type { CheckResult } from "@shared/types";
import type { AppContext, AppEnv } from "../app";
import { ApiError } from "../lib/errors";
import { maskEmail } from "../lib/log";
import { assertSupported, toCheckResult } from "../lib/result";
import { parseEmail, parseFresh } from "../lib/validate";
import { mailboxlayer } from "../upstream/mailboxlayer";
import type { Provider } from "../upstream/provider";

const DEFAULT_SECRET_TTL_SECONDS = 30;

function secretTtl(value: string | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SECRET_TTL_SECONDS;
}

export async function runCheck(
  c: AppContext,
  email: string,
  _fresh: boolean,
  provider: Provider = mailboxlayer,
): Promise<CheckResult> {
  const log = c.get("log");
  const raw = await provider.check(email, {
    secretTtlSeconds: secretTtl(c.env.SECRET_TTL_SECONDS),
    log,
  });
  assertSupported(email, raw);
  const result = toCheckResult(email, raw, new Date());
  log.info("check complete", { email: maskEmail(email), verdict: result.verdict });
  return result;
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
  .get("/", async (c) => {
    const email = parseEmail(c.req.query("email"));
    return c.json(await runCheck(c, email, parseFresh(c.req.query("fresh"))));
  })
  .post("/", async (c) => {
    const body = await readJsonBody(c);
    const email = parseEmail(body.email);
    return c.json(await runCheck(c, email, parseFresh(body.fresh)));
  });
