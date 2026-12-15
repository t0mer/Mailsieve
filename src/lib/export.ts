import type { CheckResult } from "@shared/types";

const CSV_COLUMNS = [
  ["email", (r: CheckResult) => r.email],
  ["checked_as", (r: CheckResult) => r.checkedAs],
  ["verdict", (r: CheckResult) => r.verdict],
  ["reason", (r: CheckResult) => r.reason],
  ["score", (r: CheckResult) => r.score],
  ["did_you_mean", (r: CheckResult) => r.didYouMean],
  ["format_valid", (r: CheckResult) => r.checks.formatValid],
  ["mx_found", (r: CheckResult) => r.checks.mxFound],
  ["smtp_check", (r: CheckResult) => r.checks.smtpCheck],
  ["catch_all", (r: CheckResult) => r.checks.catchAll],
  ["role", (r: CheckResult) => r.checks.role],
  ["disposable", (r: CheckResult) => r.checks.disposable],
  ["free", (r: CheckResult) => r.checks.free],
  ["cached", (r: CheckResult) => r.cached],
  ["checked_at", (r: CheckResult) => r.checkedAt],
] as const;

/**
 * Escapes one CSV cell (RFC 4180) and neutralises spreadsheet formula injection:
 * text starting with = + - @ (or tab/CR) is prefixed with an apostrophe.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly CheckResult[]): string {
  const header = CSV_COLUMNS.map(([name]) => name).join(",");
  const lines = rows.map((row) => CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}

export function toJson(rows: readonly CheckResult[]): string {
  return JSON.stringify(rows, null, 2);
}

/** Triggers a client-side download of `content`. */
export function downloadFile(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoke after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function exportResults(
  rows: readonly CheckResult[],
  format: "csv" | "json",
  prefix: string,
): void {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  if (format === "csv")
    downloadFile(`${prefix}-${stamp}.csv`, toCsv(rows), "text/csv;charset=utf-8");
  else downloadFile(`${prefix}-${stamp}.json`, toJson(rows), "application/json");
}
