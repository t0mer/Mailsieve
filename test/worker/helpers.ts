import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import type { Env } from "../../worker/env";
import app from "../../worker/index";
import homepage from "../fixtures/homepage.html?raw";
import { listTokens } from "../../worker/lib/tokens";

export const FIXTURE_SECRET = "FIXTURE_SECRET_0123456789abcdef";

export type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>;

/**
 * Replaces global fetch (shared with the Worker in this isolate). The homepage
 * serves the fixture unless `homepageHandler` overrides it; every other
 * mailboxlayer URL goes to `checkHandler`. Anything else fails the test.
 */
export function mockUpstream(opts: { check: Route; homepage?: Route }) {
  const calls = { homepage: 0, check: [] as URL[] };
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "mailboxlayer.com") throw new Error(`unexpected fetch: ${url.href}`);
    if (url.pathname === "/") {
      calls.homepage++;
      return opts.homepage
        ? opts.homepage(url, init)
        : new Response(homepage, { headers: { "Content-Type": "text/html" } });
    }
    calls.check.push(url);
    return opts.check(url, init);
  });
  return { spy, calls };
}

export const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

export const unauthorized = () =>
  new Response("Unauthorized", { headers: { "Content-Type": "text/html; charset=UTF-8" } });

export const allowLimiter: RateLimit = { limit: async () => ({ success: true }) };
export const denyLimiter: RateLimit = { limit: async () => ({ success: false }) };

/**
 * Calls the Worker app with env overrides (allow-all rate limiter by default)
 * and waits for waitUntil work such as cache writes. By default the request
 * looks like it comes from the dashboard page (`Sec-Fetch-Site: same-origin`);
 * pass `browser: false` to act as a non-browser API client.
 */
export async function call(
  path: string,
  overrides: Partial<Env> = {},
  init?: RequestInit,
  { browser = true }: { browser?: boolean } = {},
) {
  const ctx = createExecutionContext();
  const request = new Request(`https://mailsieve.test${path}`, init);
  if (browser && !request.headers.has("Sec-Fetch-Site")) {
    request.headers.set("Sec-Fetch-Site", "same-origin");
  }
  const res = await app.fetch(
    request,
    { ...env, RATE_LIMITER: allowLimiter, LOGIN_LIMITER: allowLimiter, ...overrides },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

let counter = 0;
/** Unique address per test so the shared Cache API never leaks between tests. */
export const uniqueEmail = () => `user${Date.now()}x${counter++}@gmail.com`;

/** Removes every API token row, revoked ones included (revoking only marks a row). */
export async function resetTokens(db: D1Database): Promise<void> {
  await listTokens(db); // creates the schema on a fresh database
  await db.prepare("DELETE FROM api_tokens").run();
}
