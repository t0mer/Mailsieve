import { describe, expect, it } from "vitest";
import { ApiError } from "../../worker/lib/errors";
import { maskEmail } from "../../worker/lib/log";
import { parseEmail, parseFresh, stripSubaddress } from "../../worker/lib/validate";

describe("parseEmail", () => {
  it.each(["a@b.co", "  John.Doe+tag@Example.com  ", "x=y%z@example.org", "üser@bücher.de"])(
    "accepts %s",
    (email) => {
      expect(parseEmail(email)).toBe(email.trim());
    },
  );

  it("keeps the local part's case", () => {
    expect(parseEmail("John@Example.com")).toBe("John@Example.com");
  });

  it.each([undefined, null, 42, "", "   ", "no-at-sign", "a@b", "a b@c.com", "a@@b.com", "@b.com"])(
    "rejects %s with INVALID_EMAIL",
    (input) => {
      expect(() => parseEmail(input)).toThrow(ApiError);
      try {
        parseEmail(input);
      } catch (e) {
        expect((e as ApiError).code).toBe("INVALID_EMAIL");
        expect((e as ApiError).status).toBe(400);
      }
    },
  );

  it("rejects addresses longer than 254 chars", () => {
    const email = `${"a".repeat(64)}@${"b".repeat(186)}.com`;
    expect(email.length).toBe(255);
    expect(() => parseEmail(email)).toThrow(/254/);
  });
});

describe("parseFresh", () => {
  it.each([
    ["1", true],
    ["true", true],
    [true, true],
    ["0", false],
    [undefined, false],
    [false, false],
  ])("%s → %s", (v, expected) => {
    expect(parseFresh(v)).toBe(expected);
  });
});

describe("maskEmail", () => {
  it("masks the local part", () => {
    expect(maskEmail("john.doe@example.com")).toBe("j***@example.com");
    expect(maskEmail("garbage")).toBe("***");
  });
});

describe("stripSubaddress", () => {
  it.each([
    ["name+tag@example.com", "name@example.com"],
    ["Name+a+b@Example.com", "Name@Example.com"],
    ["name+@example.com", "name@example.com"],
    ["name@example.com", "name@example.com"],
    ["+tag@example.com", "+tag@example.com"],
    ['"a+b"@example.com', '"a+b"@example.com'],
    ['a"+x@example.com', 'a"+x@example.com'],
    ["a.+tag@example.com", "a.+tag@example.com"],
    ["a@sub+domain.example.com", "a@sub+domain.example.com"],
  ])("%s → %s", (input, expected) => {
    expect(stripSubaddress(input)).toBe(expected);
  });
});
