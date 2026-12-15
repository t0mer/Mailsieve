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

/** Accepts `1`, `true` (query or JSON) as truthy. */
export function parseFresh(value: unknown): boolean {
  return value === true || value === "1" || value === "true";
}
