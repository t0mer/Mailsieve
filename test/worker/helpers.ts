import { vi } from "vitest";
import homepage from "../fixtures/homepage.html?raw";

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
