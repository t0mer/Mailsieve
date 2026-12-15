import { isValidEmail } from "@shared/types";

export const BULK_MAX = 500;

export interface ParsedEmails {
  /** Unique, valid addresses in input order, capped at `max`. */
  valid: string[];
  /** Tokens that failed validation (each listed once). */
  invalid: string[];
  /** Number of repeated addresses dropped (case-insensitive). */
  duplicates: number;
  /** Valid, unique addresses dropped because of the cap. */
  overLimit: number;
  /** All non-empty tokens seen. */
  total: number;
}

/** Splits on newlines, commas and semicolons; strips whitespace, quotes and <angle brackets>. */
export function tokenize(text: string): string[] {
  return text
    .split(/[\r\n,;]+/)
    .map((token) =>
      token
        .trim()
        .replace(/^["'<]+|["'>]+$/g, "")
        .trim(),
    )
    .filter((token) => token.length > 0);
}

export function parseEmails(text: string, max = BULK_MAX): ParsedEmails {
  const tokens = tokenize(text);
  const seen = new Set<string>();
  const invalidSeen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  let overLimit = 0;

  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    if (!isValidEmail(token)) {
      if (!invalidSeen.has(key)) {
        invalidSeen.add(key);
        invalid.push(token);
      }
      continue;
    }
    if (valid.length >= max) overLimit += 1;
    else valid.push(token);
  }

  return { valid, invalid, duplicates, overLimit, total: tokens.length };
}
