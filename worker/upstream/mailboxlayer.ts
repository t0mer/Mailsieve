import { createHash } from "node:crypto";
import { UpstreamError } from "../lib/errors";
import { maskEmail, type Logger } from "../lib/log";
import type { Provider, ProviderOptions } from "./provider";

export const HOMEPAGE_URL = "https://mailboxlayer.com/";
export const CHECK_URL = "https://mailboxlayer.com/php_helper_scripts/email_api_n.php";

/** One fixed, realistic desktop UA. Never rotated. */
export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const UPSTREAM_TIMEOUT_MS = 15_000;

export function md5Hex(value: string): string {
  return createHash("md5").update(value).digest("hex");
}

/** Builds the upstream check URL; `URLSearchParams` encodes `+`, `=`, `%`, unicode. */
export function buildCheckUrl(email: string, secret: string): string {
  const params = new URLSearchParams({
    secret_key: md5Hex(email + secret),
    email_address: email,
    smtp: "1",
  });
  return `${CHECK_URL}?${params.toString()}`;
}

function isTimeout(err: unknown): boolean {
  return err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
}

interface UpstreamResponse {
  status: number;
  ok: boolean;
  body: string;
}

/**
 * GETs `url` and reads the whole body inside one guarded section: the timeout
 * signal also aborts a stalled body, and a mid-body reset must map to an
 * UpstreamError rather than surfacing as INTERNAL.
 */
async function upstreamFetch(url: string): Promise<UpstreamResponse> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Referer: HOMEPAGE_URL },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return { status: res.status, ok: res.ok, body: await res.text() };
  } catch (err) {
    if (isTimeout(err)) throw new UpstreamError("TIMEOUT", "Upstream timed out");
    throw new UpstreamError("UPSTREAM_ERROR", "Upstream unreachable");
  }
}

/** Reads `input[name="scl_request_secret"]`'s value from the homepage with HTMLRewriter. */
export async function extractSecret(res: Response): Promise<string | null> {
  const found: { value: string | null } = { value: null };
  const rewriter = new HTMLRewriter().on('input[name="scl_request_secret"]', {
    element(el) {
      found.value ??= el.getAttribute("value");
    },
  });
  await rewriter.transform(res).arrayBuffer();
  return found.value?.trim() || null;
}

/**
 * The secret is global (not session-bound) and rotates every ~40–60 s, so no
 * cookies are forwarded. Cookie forwarding was verified unnecessary.
 */
export async function fetchSecret(): Promise<string> {
  const res = await upstreamFetch(HOMEPAGE_URL);
  if (!res.ok) {
    throw new UpstreamError("SECRET_NOT_FOUND", `Homepage returned HTTP ${res.status}`);
  }
  const secret = await extractSecret(new Response(res.body));
  if (!secret) throw new UpstreamError("SECRET_NOT_FOUND", "scl_request_secret input not found");
  return secret;
}

// ---- Per-isolate secret cache: concurrent requests share one in-flight fetch.

interface SecretState {
  promise: Promise<string>;
  startedAt: number;
  /** Set once resolved; TTL counts from resolution. */
  fetchedAt: number | null;
}

/**
 * A pending fetch older than this is abandoned. The shared promise belongs to
 * the first caller's request; if that request is cancelled the promise may
 * never settle, and without this cap every later caller would hang on it.
 */
export const IN_FLIGHT_MAX_MS = UPSTREAM_TIMEOUT_MS + 1_000;

let secretState: SecretState | null = null;

export function getSecret(ttlSeconds: number, now: () => number = Date.now): Promise<string> {
  const s = secretState;
  const t = now();
  if (s) {
    const fresh =
      s.fetchedAt === null
        ? t - s.startedAt < IN_FLIGHT_MAX_MS
        : t - s.fetchedAt < ttlSeconds * 1000;
    if (fresh) return s.promise;
  }

  const state: SecretState = { promise: fetchSecret(), startedAt: t, fetchedAt: null };
  secretState = state;
  state.promise.then(
    () => {
      state.fetchedAt = now();
    },
    () => {
      if (secretState === state) secretState = null;
    },
  );
  return state.promise;
}

/**
 * Drops the cached secret if it is still `stale`. When several requests fail
 * on the same secret, only the first triggers a refetch; the rest share it.
 */
export async function invalidateSecret(stale: string): Promise<void> {
  const s = secretState;
  if (!s || s.fetchedAt === null) return;
  if ((await s.promise) === stale && secretState === s) secretState = null;
}

/** Test hook: forget the cached secret. */
export function resetSecretCache(): void {
  secretState = null;
}

// ---- Response classification

type Attempt =
  | { kind: "ok"; raw: Record<string, unknown> }
  | { kind: "retry"; info: string }
  | { kind: "fatal"; error: UpstreamError };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function classify(body: string): Attempt {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // Bad or expired secret: HTTP 200, text/html, body "Unauthorized".
    return { kind: "retry", info: body.trim().slice(0, 80) || "empty response" };
  }
  if (!isRecord(parsed)) return { kind: "retry", info: "unexpected response" };

  const error = parsed.error;
  if (parsed.success === false || error !== undefined) {
    const err = isRecord(error) ? error : {};
    const type = typeof err.type === "string" ? err.type : typeof error === "string" ? error : "";
    const info = typeof err.info === "string" ? err.info : type || "unknown error";
    if (err.code === 211 || type === "format_not_valid") {
      return { kind: "fatal", error: new UpstreamError("INVALID_FORMAT", info) };
    }
    if (type === "ratelimit_exceeded") {
      return { kind: "fatal", error: new UpstreamError("UPSTREAM_ERROR", "rate limit exceeded") };
    }
    return { kind: "retry", info };
  }
  return { kind: "ok", raw: parsed };
}

async function attempt(email: string, secret: string, log: Logger): Promise<Attempt> {
  const started = Date.now();
  const res = await upstreamFetch(buildCheckUrl(email, secret));
  const result = classify(res.body);
  log.info("upstream check", {
    email: maskEmail(email),
    status: res.status,
    outcome: result.kind,
    upstreamMs: Date.now() - started,
  });
  return result;
}

export async function checkEmail(
  email: string,
  { secretTtlSeconds, log }: ProviderOptions,
): Promise<Record<string, unknown>> {
  let secret = await getSecret(secretTtlSeconds);
  let result = await attempt(email, secret, log);

  if (result.kind === "retry") {
    log.warn("upstream rejected request, refreshing secret", { info: result.info });
    await invalidateSecret(secret);
    secret = await getSecret(secretTtlSeconds);
    result = await attempt(email, secret, log);
  }

  if (result.kind === "ok") return result.raw;
  if (result.kind === "fatal") throw result.error;
  throw new UpstreamError("UPSTREAM_ERROR", result.info);
}

export const mailboxlayer: Provider = {
  name: "mailboxlayer",
  check: checkEmail,
  /** Reachable means a fresh homepage fetch yields a secret (bypasses the secret cache). */
  async probe() {
    try {
      await fetchSecret();
      return true;
    } catch {
      return false;
    }
  },
};
