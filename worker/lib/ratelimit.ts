import { ApiError } from "./errors";

/** Must match `ratelimits[0].simple.period` in wrangler.jsonc. */
export const RATE_LIMIT_PERIOD_SECONDS = 60;

/**
 * Rate-limit key for a client IP. IPv6 clients usually control a whole /64,
 * so they are keyed by that prefix; otherwise rotating addresses would give a
 * fresh bucket per request. IPv4 addresses are used as-is.
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  // IPv4-mapped IPv6 (::ffff:203.0.113.7): key by the IPv4 address.
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1);
  const [head = "", tail = ""] = ip.toLowerCase().split("::", 2);
  const headParts = head ? head.split(":") : [];
  const tailParts = ip.includes("::") && tail ? tail.split(":") : [];
  const missing = 8 - headParts.length - tailParts.length;
  const full = ip.includes("::")
    ? [...headParts, ...Array<string>(Math.max(missing, 0)).fill("0"), ...tailParts]
    : headParts;
  return `${full
    .slice(0, 4)
    .map((h) => h.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/**
 * Throws RATE_LIMITED (with Retry-After) when the per-IP limit is exceeded.
 * A `scope` gives the endpoint its own bucket for the same IP.
 */
export async function enforceRateLimit(
  limiter: RateLimit,
  ip: string,
  scope?: string,
): Promise<void> {
  const key = scope ? `${scope}:${rateLimitKey(ip)}` : rateLimitKey(ip);
  const { success } = await limiter.limit({ key });
  if (!success) {
    throw new ApiError(
      "RATE_LIMITED",
      `Too many requests — try again in ${RATE_LIMIT_PERIOD_SECONDS} seconds`,
      { "Retry-After": String(RATE_LIMIT_PERIOD_SECONDS) },
    );
  }
}
