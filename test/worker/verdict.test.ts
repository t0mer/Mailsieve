import { describe, expect, it } from "vitest";
import { computeVerdict } from "../../worker/lib/verdict";

const base = {
  format_valid: true,
  mx_found: true,
  smtp_check: true,
  catch_all: false,
  disposable: false,
};

describe("computeVerdict", () => {
  it("1. invalid format wins over everything", () => {
    expect(computeVerdict({ ...base, format_valid: false, catch_all: true })).toEqual({
      verdict: "invalid",
      reason: "Invalid format",
    });
  });

  it("2. no MX → undeliverable", () => {
    expect(computeVerdict({ ...base, mx_found: false, catch_all: true }).verdict).toBe(
      "undeliverable",
    );
    expect(computeVerdict({ ...base, mx_found: false }).reason).toBe("Domain has no mail servers");
  });

  it("2a. sub_status mailbox_not_found → undeliverable, even when catch_all is true", () => {
    expect(
      computeVerdict({
        ...base,
        smtp_check: false,
        catch_all: true,
        sub_status: "mailbox_not_found",
      }),
    ).toEqual({ verdict: "undeliverable", reason: "Mailbox not found" });
  });

  it("2a. sub_status smtp_blocked → unknown", () => {
    expect(computeVerdict({ ...base, smtp_check: false, sub_status: "smtp_blocked" })).toEqual({
      verdict: "unknown",
      reason: "Mail server blocked verification",
    });
  });

  it("3. catch-all → risky, before disposable and smtp", () => {
    const r = computeVerdict({ ...base, catch_all: true, disposable: true });
    expect(r.verdict).toBe("risky");
    expect(r.reason).toMatch(/Catch-all/);
  });

  it("4. disposable → risky", () => {
    expect(computeVerdict({ ...base, disposable: true })).toEqual({
      verdict: "risky",
      reason: "Disposable address",
    });
  });

  it("5. smtp_check → deliverable", () => {
    expect(computeVerdict(base)).toEqual({ verdict: "deliverable", reason: "Mailbox exists" });
  });

  it("6. otherwise → undeliverable (mailbox not found)", () => {
    expect(computeVerdict({ ...base, smtp_check: false })).toEqual({
      verdict: "undeliverable",
      reason: "Mailbox not found",
    });
  });

  it("catch_all null is not treated as catch-all", () => {
    expect(computeVerdict({ ...base, catch_all: null }).verdict).toBe("deliverable");
  });

  describe("7. missing or ambiguous fields → unknown", () => {
    it.each(["format_valid", "mx_found", "disposable", "smtp_check"])("missing %s", (key) => {
      const raw = Object.fromEntries(Object.entries(base).filter(([k]) => k !== key));
      expect(computeVerdict(raw).verdict).toBe("unknown");
    });

    it("non-boolean value", () => {
      expect(computeVerdict({ ...base, smtp_check: "yes" }).verdict).toBe("unknown");
    });

    it("empty payload", () => {
      expect(computeVerdict({}).verdict).toBe("unknown");
    });
  });
});
