import { isValidEmail, MAX_EMAIL_LENGTH } from "@shared/types";
import { ApiError } from "./errors";

/** Trims and validates a user-supplied address. The local part keeps its case. */
export function parseEmail(input: unknown): string {
  if (typeof input !== "string" || input.trim() === "") {
    throw new ApiError("INVALID_EMAIL", "An email address is required");
  }
  const email = input.trim();
  if (email.length > MAX_EMAIL_LENGTH) {
    throw new ApiError("INVALID_EMAIL", `Email must be at most ${MAX_EMAIL_LENGTH} characters`);
  }
  if (!isValidEmail(email)) {
    throw new ApiError("INVALID_EMAIL", "That doesn't look like a valid email address");
  }
  return email;
}

/**
 * Drops a `+tag` sub-address (`name+tag@x.com` → `name@x.com`) because upstream
 * can't check sub-addresses. Left alone when stripping would leave an empty or
 * malformed local part: a leading `+`, a base ending in `.`, or any quote.
 */
export function stripSubaddress(email: string): string {
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const plus = local.indexOf("+");
  if (plus <= 0 || local.includes('"')) return email;
  const base = local.slice(0, plus);
  return base.endsWith(".") ? email : base + email.slice(at);
}

/** Accepts `1`, `true` (query or JSON) as truthy. */
export function parseFresh(value: unknown): boolean {
  return value === true || value === "1" || value === "true";
}
