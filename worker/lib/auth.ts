import { createHash, timingSafeEqual } from "node:crypto";
import { getCookie } from "hono/cookie";
import type { AppContext } from "../app";
import { ApiError } from "./errors";
import { loginConfig, SESSION_COOKIE, verifySession } from "./session";
import { findToken, touchToken } from "./tokens";

/** Constant-time comparison that also hides both lengths (compares SHA-256 digests). */
export function digestEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a).digest();
  const db = createHash("sha256").update(b).digest();
  return timingSafeEqual(da, db);
}

/** Who made the request: a signed-in admin, an API-token holder, or nobody. */
export type Caller = "session" | "token" | "anonymous";

export const unauthorized = (message: string) =>
  new ApiError("UNAUTHORIZED", message, { "WWW-Authenticate": 'Bearer realm="mailsieve"' });

/**
 * A request that sends an Authorization header must send a valid API token
 * (generated in Settings): a wrong or revoked one is a 401, never a silent
 * fall back to anonymous. Without the header (or with an empty "Bearer " from
 * an unset shell variable), a valid session cookie makes the caller "session".
 */
export async function identifyCaller(c: AppContext): Promise<Caller> {
  const header = c.req.header("Authorization");
  if (header !== undefined && !/^(Bearer)?$/i.test(header.trim())) {
    const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
    const id = token ? await findToken(c.env.HISTORY_DB, token) : null;
    if (!id) throw unauthorized("A valid API token is required");
    const log = c.get("log");
    c.executionCtx.waitUntil(
      touchToken(c.env.HISTORY_DB, id).catch((err: unknown) =>
        log.warn("token last-used update failed", { error: String(err) }),
      ),
    );
    return "token";
  }
  const cfg = loginConfig(c.env);
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cfg && cookie && (await verifySession(cfg, cookie))) return "session";
  return "anonymous";
}

/** Throws UNAUTHORIZED unless the caller is signed in or sends a valid API token. */
export async function requireAuthenticated(c: AppContext): Promise<Caller> {
  const caller = await identifyCaller(c);
  if (caller === "anonymous") throw unauthorized("Sign in or send a valid API token");
  return caller;
}

/** Throws UNAUTHORIZED unless the caller is signed in (an API token is not enough). */
export async function requireSession(c: AppContext): Promise<void> {
  if ((await identifyCaller(c)) !== "session") {
    throw new ApiError("UNAUTHORIZED", "Sign in to manage API tokens");
  }
}
