import { describe, expect, it, vi } from "vitest";
import { cleanupLegacyStorage } from "@/lib/legacy-storage";
import { ApiError, apiRequest } from "@/lib/api";
import { friendlyError } from "@/lib/error-copy";
import { sanitizeSettings } from "@/lib/settings";
import { stageOutcomes } from "@/lib/sieve";
import { jsonResponse, makeResult } from "./fixtures";

describe("stageOutcomes", () => {
  it("fails Format and skips the rest for invalid syntax", () => {
    const result = makeResult({
      verdict: "invalid",
      checks: { ...makeResult().checks, formatValid: false },
    });
    expect(stageOutcomes(result)).toEqual(["fail", "skip", "skip", "skip"]);
  });
  it("fails MX and skips Mailbox when there are no mail servers", () => {
    const result = makeResult({
      verdict: "undeliverable",
      checks: { ...makeResult().checks, mxFound: false },
    });
    expect(stageOutcomes(result)).toEqual(["pass", "pass", "fail", "skip"]);
  });
  it("warns on disposable domains and risky mailboxes", () => {
    const result = makeResult({
      verdict: "risky",
      checks: { ...makeResult().checks, disposable: true },
    });
    expect(stageOutcomes(result)).toEqual(["pass", "warn", "pass", "warn"]);
  });
  it("maps the verdict to the Mailbox stage", () => {
    expect(stageOutcomes(makeResult())[3]).toBe("pass");
    expect(stageOutcomes(makeResult({ verdict: "undeliverable" }))[3]).toBe("fail");
    expect(stageOutcomes(makeResult({ verdict: "unknown" }))[3]).toBe("warn");
  });
});

describe("cleanupLegacyStorage", () => {
  it("drops the old browser history and the saved API token, keeping preferences", () => {
    localStorage.setItem("mailsieve-history", JSON.stringify([{ id: "1" }]));
    localStorage.setItem(
      "mailsieve-settings",
      JSON.stringify({ apiToken: "old-secret", bulkDelayMs: 900, defaultFresh: true }),
    );
    localStorage.setItem("mailsieve-theme", "dark");
    cleanupLegacyStorage();
    expect(localStorage.getItem("mailsieve-history")).toBeNull();
    expect(JSON.parse(localStorage.getItem("mailsieve-settings") ?? "null")).toEqual({
      bulkDelayMs: 900,
      defaultFresh: true,
    });
    expect(localStorage.getItem("mailsieve-theme")).toBe("dark");
  });

  it("leaves current settings and broken JSON alone", () => {
    localStorage.setItem("mailsieve-settings", JSON.stringify({ bulkDelayMs: 600 }));
    cleanupLegacyStorage();
    expect(localStorage.getItem("mailsieve-settings")).toBe(JSON.stringify({ bulkDelayMs: 600 }));
    localStorage.setItem("mailsieve-settings", "{broken");
    expect(() => cleanupLegacyStorage()).not.toThrow();
  });
});

describe("sanitizeSettings", () => {
  it("applies defaults and enforces the minimum bulk delay", () => {
    expect(sanitizeSettings(null)).toEqual({ bulkDelayMs: 500, defaultFresh: false });
    expect(sanitizeSettings({ bulkDelayMs: 10 }).bulkDelayMs).toBe(250);
    expect(sanitizeSettings({ bulkDelayMs: "fast", apiToken: 5, defaultFresh: "yes" })).toEqual({
      bulkDelayMs: 500,
      defaultFresh: false,
    });
  });
});

describe("apiRequest", () => {
  it("parses the error envelope and Retry-After", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: { code: "RATE_LIMITED", message: "slow" } }, 429, {
        "Retry-After": "42",
      }),
    );
    const error = await apiRequest("/api/check").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "RATE_LIMITED", status: 429, retryAfter: 42 });
  });

  it("treats a non-JSON error body as INTERNAL", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<html>oops</html>", { status: 502 }),
    );
    await expect(apiRequest("/api/check")).rejects.toMatchObject({ code: "INTERNAL", status: 502 });
  });

  it("rethrows aborts untouched", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("Aborted", "AbortError"));
    await expect(apiRequest("/api/check")).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("friendlyError", () => {
  it("defaults RATE_LIMITED to 60 s without a Retry-After", () => {
    expect(friendlyError(new ApiError("RATE_LIMITED", "x", 429, null)).retryAfter).toBe(60);
  });
  it("never echoes unknown error messages", () => {
    expect(friendlyError(new Error("stack trace here")).message).not.toContain("stack");
  });
});
