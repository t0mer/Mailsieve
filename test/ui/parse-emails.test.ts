import { describe, expect, it } from "vitest";
import { BULK_MAX, parseEmails, tokenize } from "@/lib/parse-emails";

describe("parseEmails", () => {
  it("splits on newlines, commas and semicolons and trims", () => {
    const parsed = parseEmails("a@example.com\r\n b@example.com , c@example.com;d@example.com\n\n");
    expect(parsed.valid).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
      "d@example.com",
    ]);
    expect(parsed.total).toBe(4);
  });

  it("strips quotes and angle brackets from CSV-ish input", () => {
    expect(tokenize("\"a@example.com\", <b@example.com>, 'c@example.com'")).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
    ]);
  });

  it("dedupes case-insensitively, keeping the first spelling", () => {
    const parsed = parseEmails(
      "Alice@Example.com\nalice@example.com\nALICE@EXAMPLE.COM\nbob@example.com",
    );
    expect(parsed.valid).toEqual(["Alice@Example.com", "bob@example.com"]);
    expect(parsed.duplicates).toBe(2);
  });

  it("lists invalid lines once and excludes them", () => {
    const parsed = parseEmails(
      "good@example.com\nnot-an-email\nnot-an-email\nmissing@tld\n@example.com",
    );
    expect(parsed.valid).toEqual(["good@example.com"]);
    expect(parsed.invalid).toEqual(["not-an-email", "missing@tld", "@example.com"]);
    expect(parsed.duplicates).toBe(1);
  });

  it(`caps the run at ${BULK_MAX} valid addresses`, () => {
    const input = Array.from({ length: BULK_MAX + 25 }, (_, i) => `user${i}@example.com`).join(
      "\n",
    );
    const parsed = parseEmails(input);
    expect(parsed.valid).toHaveLength(BULK_MAX);
    expect(parsed.valid.at(-1)).toBe(`user${BULK_MAX - 1}@example.com`);
    expect(parsed.overLimit).toBe(25);
  });

  it("keeps + addresses (the API decides whether they are supported)", () => {
    expect(parseEmails("name+tag@example.com").valid).toEqual(["name+tag@example.com"]);
  });

  it("handles empty input", () => {
    expect(parseEmails("  \n ,; ")).toEqual({
      valid: [],
      invalid: [],
      duplicates: 0,
      overLimit: 0,
      total: 0,
    });
  });
});
