import type { CheckResult } from "@shared/types";

const CACHE_ORIGIN = "https://cache.mailsieve.internal/check/";

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Synthetic cache key; the address is hashed so it never appears in the key. */
export async function cacheKey(email: string): Promise<Request> {
  return new Request(CACHE_ORIGIN + (await sha256Hex(email.toLowerCase())));
}

export function parseTtl(value: string | undefined, fallback: number): number {
  // Unset or blank means "use the default" (Number("") would be 0 = disabled).
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export async function readCachedResult(email: string): Promise<CheckResult | null> {
  const hit = await caches.default.match(await cacheKey(email));
  if (!hit) return null;
  const result = await hit.json<CheckResult>();
  return { ...result, cached: true };
}

/**
 * Stores a successful result under the address the client asked for (upstream
 * may echo a normalized form). No-op when `ttl` is 0.
 */
export async function writeCachedResult(
  email: string,
  result: CheckResult,
  ttl: number,
): Promise<void> {
  if (ttl <= 0) return;
  const body = JSON.stringify({ ...result, cached: false });
  await caches.default.put(
    await cacheKey(email),
    new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `max-age=${ttl}`,
      },
    }),
  );
}
