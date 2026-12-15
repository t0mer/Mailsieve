import type { CheckResult } from "@shared/types";

export const SIEVE_STAGES = ["Format", "Domain", "MX", "Mailbox"] as const;
export const STAGE_STEP_MS = 650;

export type StageOutcome = "pass" | "fail" | "warn" | "skip";

/** Final pass/fail state of each sieve stage for a result. */
export function stageOutcomes(result: CheckResult): StageOutcome[] {
  const { formatValid, mxFound, disposable } = result.checks;
  if (!formatValid) return ["fail", "skip", "skip", "skip"];
  const domain: StageOutcome = disposable ? "warn" : "pass";
  if (!mxFound) return ["pass", domain, "fail", "skip"];
  const mailbox: StageOutcome =
    result.verdict === "deliverable"
      ? "pass"
      : result.verdict === "undeliverable"
        ? "fail"
        : "warn";
  return ["pass", domain, "pass", mailbox];
}
