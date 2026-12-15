import type { CheckResult } from "@shared/types";
import { UpstreamError } from "./errors";
import { computeVerdict } from "./verdict";

const bool = (v: unknown): boolean => v === true;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Upstream mangles some valid addresses (it strips the local part before `+`).
 * When it echoes a different address, or rejects the syntax of an address that
 * passed our own validation, its verdict is about the wrong mailbox.
 */
export function assertSupported(requested: string, raw: Record<string, unknown>): void {
  const echoed = str(raw.email);
  const mismatch = echoed !== "" && echoed.toLowerCase() !== requested.toLowerCase();
  if (mismatch || raw.format_valid === false) {
    throw new UpstreamError(
      "UNSUPPORTED",
      "The upstream checker can't verify this address form (for example, + sub-addressing)",
    );
  }
}

export function toCheckResult(
  email: string,
  raw: Record<string, unknown>,
  checkedAt: Date,
): CheckResult {
  const { verdict, reason } = computeVerdict(raw);
  const score = typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : null;
  const didYouMean = str(raw.did_you_mean).trim() || null;
  return {
    email,
    verdict,
    reason,
    score,
    didYouMean,
    checks: {
      formatValid: bool(raw.format_valid),
      mxFound: bool(raw.mx_found),
      smtpCheck: bool(raw.smtp_check),
      catchAll: typeof raw.catch_all === "boolean" ? raw.catch_all : null,
      role: bool(raw.role),
      disposable: bool(raw.disposable),
      free: bool(raw.free),
    },
    user: str(raw.user),
    domain: str(raw.domain),
    cached: false,
    checkedAt: checkedAt.toISOString(),
    raw,
  };
}
