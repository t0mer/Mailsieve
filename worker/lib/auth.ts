import { createHash, timingSafeEqual } from "node:crypto";
import { getCookie } from "hono/cookie";
import type { AppContext } from "../app";
import { ApiError } from "./errors";
import { loginConfig, SESSION_COOKIE, verifySession } from "./session";
import { findToken, needsTouch, touchToken } from "./tokens";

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
    const found = token ? await findToken(c.env.HISTORY_DB, token) : null;
    if (!found) throw unauthorized("A valid API token is required");
    if (needsTouch(found)) {
      const log = c.get("log");
      c.executionCtx.waitUntil(
        touchToken(c.env.HISTORY_DB, found.id).catch((err: unknown) =>
          log.warn("token last-used update failed", { error: String(err) }),
        ),
      );
    }
    c.set("tokenId", found.id);
    return "token";
  }
  return (await hasSession(c)) ? "session" : "anonymous";
}

async function hasSession(c: AppContext): Promise<boolean> {
  const cfg = loginConfig(c.env);
  const cookie = getCookie(c, SESSION_COOKIE);
  return !!cfg && !!cookie && (await verifySession(cfg, cookie));
}

/** Throws UNAUTHORIZED unless the caller is signed in or sends a valid API token. */
export async function requireAuthenticated(c: AppContext): Promise<Caller> {
  const caller = await identifyCaller(c);
  if (caller === "anonymous") throw unauthorized("Sign in or send a valid API token");
  return caller;
}

/**
 * Throws UNAUTHORIZED unless the session cookie is valid. Any Authorization
 * header is ignored: an API token is never enough to manage tokens or read usage.
 */
export async function requireSession(
  c: AppContext,
  message = "Sign in to manage API tokens",
): Promise<void> {
  if (!(await hasSession(c))) {
    throw new ApiError("UNAUTHORIZED", message);
  }
}
