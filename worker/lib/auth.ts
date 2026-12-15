import { createHash, timingSafeEqual } from "node:crypto";
import { getCookie } from "hono/cookie";
import type { AppContext } from "../app";
import { ApiError } from "./errors";
import { loginConfig, SESSION_COOKIE, verifySession } from "./session";

const encoder = new TextEncoder();

/** Constant-time string comparison (length is not secret; content is). */
export function safeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.byteLength !== bb.byteLength) {
    // Still spend comparable time so length mismatch isn't a fast path.
    timingSafeEqual(bb, bb);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

/** Constant-time comparison that also hides both lengths (compares SHA-256 digests). */
export function digestEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a).digest();
  const db = createHash("sha256").update(b).digest();
  return timingSafeEqual(da, db);
}

/** Who made the request: a signed-in admin, an API-token holder, or nobody. */
export type Caller = "session" | "token" | "anonymous";

const unauthorized = (message: string) =>
  new ApiError("UNAUTHORIZED", message, { "WWW-Authenticate": 'Bearer realm="mailsieve"' });

/**
 * A request that sends an Authorization header must send the right bearer
 * token: a wrong one is a 401, never a silent fall back to anonymous.
 * Without the header (or with an empty "Bearer " from an unset shell
 * variable), a valid session cookie makes the caller "session".
 */
export async function identifyCaller(c: AppContext): Promise<Caller> {
  const header = c.req.header("Authorization");
  if (header !== undefined && !/^(Bearer)?$/i.test(header.trim())) {
    const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
    const expected = c.env.API_TOKEN;
    if (expected && token && safeEqual(token, expected)) return "token";
    throw unauthorized("A valid bearer token is required");
  }
  const cfg = loginConfig(c.env);
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cfg && cookie && (await verifySession(cfg, cookie))) return "session";
  return "anonymous";
}

/** Throws UNAUTHORIZED unless the caller is signed in or holds the API token. */
export async function requireAuthenticated(c: AppContext): Promise<Caller> {
  const caller = await identifyCaller(c);
  if (caller === "anonymous") throw unauthorized("Sign in or send a valid bearer token");
  return caller;
}
