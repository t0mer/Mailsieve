import type { AppContext } from "../app";
import { ApiError } from "./errors";

/** Parses a JSON object body; null for anything else. */
export async function readJsonObject(c: AppContext): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return null;
}

/**
 * True when the browser says the request comes from this site's own page.
 * Browsers set Sec-Fetch-Site themselves and page scripts can't change it;
 * non-browser clients can, so this only keeps casual API use off the
 * public, token-less path. It is not an authentication check.
 */
export function isSameOriginBrowser(c: AppContext): boolean {
  return c.req.header("Sec-Fetch-Site") === "same-origin";
}

/**
 * CSRF guard for cookie-authenticated changes: the browser's `Origin` must be
 * this site. Matching the Host header too keeps the Vite dev proxy working.
 */
export function requireSameOrigin(c: AppContext): void {
  const origin = c.req.header("Origin");
  let ok = false;
  if (origin) {
    try {
      const o = new URL(origin);
      ok = o.origin === new URL(c.req.url).origin || o.host === c.req.header("Host");
    } catch {
      ok = false;
    }
  }
  if (!ok) throw new ApiError("FORBIDDEN", "Cross-site request refused");
}
