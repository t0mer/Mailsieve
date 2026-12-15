/** Types shared between the Worker API and the React UI. */

export type Verdict = "deliverable" | "undeliverable" | "risky" | "invalid" | "unknown";

export interface CheckResult {
  /** The address as the caller sent it. */
  email: string;
  /** Present when a `+tag` was stripped: the base address that was actually checked. */
  checkedAs?: string;
  verdict: Verdict;
  /** Human-readable explanation, e.g. "Mailbox exists". */
  reason: string;
  /** 0..1 confidence score from upstream. */
  score: number | null;
  didYouMean: string | null;
  checks: {
    formatValid: boolean;
    mxFound: boolean;
    smtpCheck: boolean;
    catchAll: boolean | null;
    role: boolean;
    disposable: boolean;
    free: boolean;
  };
  user: string;
  domain: string;
  cached: boolean;
  /** ISO-8601 timestamp of the upstream check. */
  checkedAt: string;
  /** Untouched upstream payload. */
  raw: Record<string, unknown>;
}

/** Where a saved check came from: the signed-in dashboard, or an API-token caller. */
export type HistorySource = "web" | "api";

/** A saved check (GET /api/history). */
export interface HistoryEntry extends CheckResult {
  id: string;
  source: HistorySource;
}

/** A generated API token as listed (GET /api/tokens). The token itself is never listed. */
export interface ApiTokenInfo {
  id: string;
  name: string;
  /** First characters of the token, to tell tokens apart. */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** POST /api/tokens: the only time the full token is returned. */
export interface CreatedApiToken {
  token: string;
  entry: ApiTokenInfo;
}

export type ApiErrorCode =
  | "INVALID_EMAIL"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "UPSTREAM_SECRET"
  | "UPSTREAM_ERROR"
  | "UPSTREAM_TIMEOUT"
  | "UNSUPPORTED_ADDRESS"
  | "INTERNAL"
  | "LOGIN_DISABLED"
  | "INVALID_REQUEST";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}

/** GET /api/auth/session */
export interface AuthSession {
  authenticated: boolean;
  username: string | null;
  /** False when the admin secrets aren't set, so nobody can sign in. */
  loginEnabled: boolean;
}

export interface HealthResponse {
  status: "ok";
  version: string;
  upstream: "reachable" | "unreachable";
}

/** Maximum length of an address accepted by the API (RFC 5321 path limit). */
export const MAX_EMAIL_LENGTH = 254;

/**
 * RFC-5322-lite: one `@`, non-empty local part without spaces, and a dotted
 * domain whose labels are alphanumeric/hyphen (IDN allowed via \p{L}).
 */
export const EMAIL_PATTERN =
  /^[^\s@]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,63}$/u;

export function isValidEmail(value: string): boolean {
  return value.length > 0 && value.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value);
}

/** Which API an API-token call used. */
export type UsageEndpoint = "check" | "history";
/** How an API-token call ended: "ok" or the error code it returned. */
export type UsageOutcome = "ok" | ApiErrorCode;

/** A token as the usage dashboard sees it (revoked ones stay so past usage keeps its name). */
export interface UsageToken {
  id: string;
  name: string;
  prefix: string;
  revoked: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** API-token calls in one UTC hour, for one token and endpoint. */
export interface UsageBucket {
  /** Start of the UTC hour, ISO-8601. */
  hour: string;
  tokenId: string;
  endpoint: UsageEndpoint;
  calls: number;
  ok: number;
  errors: number;
  cached: number;
}

export interface UsageOutcomeCount {
  tokenId: string;
  endpoint: UsageEndpoint;
  outcome: UsageOutcome;
  calls: number;
}

/** GET /api/usage. `tokens` is every active token plus revoked ones with usage in range. */
export interface UsageReport {
  from: string;
  to: string;
  tokens: UsageToken[];
  buckets: UsageBucket[];
  outcomes: UsageOutcomeCount[];
}
