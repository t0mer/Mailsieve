import type { Verdict } from "@shared/types";

export interface VerdictResult {
  verdict: Verdict;
  reason: string;
}

function flag(raw: Record<string, unknown>, key: string): boolean | undefined {
  const v = raw[key];
  return typeof v === "boolean" ? v : undefined;
}

const UNKNOWN: VerdictResult = { verdict: "unknown", reason: "Upstream result was incomplete" };

/**
 * Applies the verdict rules in order. A field the next rule depends on that is
 * missing or not a boolean makes the result `unknown` rather than guessing.
 */
export function computeVerdict(raw: Record<string, unknown>): VerdictResult {
  const formatValid = flag(raw, "format_valid");
  if (formatValid === undefined) return UNKNOWN;
  if (!formatValid) return { verdict: "invalid", reason: "Invalid format" };

  const mxFound = flag(raw, "mx_found");
  if (mxFound === undefined) return UNKNOWN;
  if (!mxFound) return { verdict: "undeliverable", reason: "Domain has no mail servers" };

  // Upstream's own SMTP sub-status beats `catch_all`, which mailboxlayer also
  // reports as true for non-existent Gmail mailboxes and no-MX domains.
  if (raw.sub_status === "mailbox_not_found") {
    return { verdict: "undeliverable", reason: "Mailbox not found" };
  }
  if (raw.sub_status === "smtp_blocked") {
    return { verdict: "unknown", reason: "Mail server blocked verification" };
  }

  if (raw.catch_all === true) {
    return { verdict: "risky", reason: "Catch-all domain — mailbox can't be confirmed" };
  }

  const disposable = flag(raw, "disposable");
  if (disposable === undefined) return UNKNOWN;
  if (disposable) return { verdict: "risky", reason: "Disposable address" };

  const smtpCheck = flag(raw, "smtp_check");
  if (smtpCheck === undefined) return UNKNOWN;
  return smtpCheck
    ? { verdict: "deliverable", reason: "Mailbox exists" }
    : { verdict: "undeliverable", reason: "Mailbox not found" };
}
