import { timingSafeEqual } from "node:crypto";
import { ApiError } from "./errors";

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

/** Throws UNAUTHORIZED unless the bearer token matches `API_TOKEN` (when set). */
export function requireBearer(authorization: string | undefined, apiToken: string | undefined) {
  if (!apiToken) return;
  const match = /^Bearer\s+(.+)$/i.exec(authorization ?? "");
  const token = match?.[1]?.trim();
  if (!token || !safeEqual(token, apiToken)) {
    throw new ApiError("UNAUTHORIZED", "A valid bearer token is required", {
      "WWW-Authenticate": 'Bearer realm="mailsieve"',
    });
  }
}
