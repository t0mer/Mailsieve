import { describe, expect, it, vi } from "vitest";
import {
  addToHistory,
  clearHistory,
  HISTORY_LIMIT,
  historyStore,
  removeFromHistory,
  sanitizeHistory,
} from "@/hooks/useHistory";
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

describe("history store", () => {
  it("adds newest first, removes and clears", () => {
    historyStore.reload();
    const a = addToHistory(makeResult({ email: "a@example.org" }));
    addToHistory(makeResult({ email: "b@example.org" }));
    expect(historyStore.get().map((e) => e.email)).toEqual(["b@example.org", "a@example.org"]);
    removeFromHistory(a.id);
    expect(historyStore.get().map((e) => e.email)).toEqual(["b@example.org"]);
    clearHistory();
    expect(historyStore.get()).toEqual([]);
    expect(localStorage.getItem("mailsieve-history")).toBe("[]");
  });

  it(`caps at ${HISTORY_LIMIT} entries, dropping the oldest`, () => {
    const many = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({
      ...makeResult({ email: `u${i}@example.org` }),
      id: String(i),
    }));
    localStorage.setItem("mailsieve-history", JSON.stringify(many));
    historyStore.reload();
    addToHistory(makeResult({ email: "new@example.org" }));
    const entries = historyStore.get();
    expect(entries).toHaveLength(HISTORY_LIMIT);
    expect(entries[0]?.email).toBe("new@example.org");
    expect(entries.at(-1)?.email).toBe(`u${HISTORY_LIMIT - 2}@example.org`);
  });

  it("drops entries without a string reason or a valid score", () => {
    const noReason: Record<string, unknown> = { ...makeResult(), id: "a" };
    delete noReason.reason;
    expect(sanitizeHistory([noReason, { ...makeResult(), id: "b", score: "high" }])).toEqual([]);
    expect(sanitizeHistory([{ ...makeResult(), id: "c", score: null }])).toHaveLength(1);
    expect(sanitizeHistory([{ ...makeResult(), id: "d", checkedAs: { x: 1 } }])).toEqual([]);
    expect(
      sanitizeHistory([{ ...makeResult(), id: "e", checkedAs: "postmaster@gmail.com" }]),
    ).toHaveLength(1);
  });

  it("drops corrupt entries and survives invalid JSON", () => {
    expect(
      sanitizeHistory([
        { id: "1" },
        null,
        "x",
        { ...makeResult(), id: "ok" },
        { ...makeResult(), id: "v", verdict: "evil" },
      ]),
    ).toHaveLength(1);
    expect(sanitizeHistory({ not: "an array" })).toEqual([]);
    localStorage.setItem("mailsieve-history", "{broken");
    historyStore.reload();
    expect(historyStore.get()).toEqual([]);
  });
});

describe("sanitizeSettings", () => {
  it("applies defaults and enforces the minimum bulk delay", () => {
    expect(sanitizeSettings(null)).toEqual({ apiToken: "", bulkDelayMs: 500, defaultFresh: false });
    expect(sanitizeSettings({ bulkDelayMs: 10 }).bulkDelayMs).toBe(250);
    expect(sanitizeSettings({ bulkDelayMs: "fast", apiToken: 5, defaultFresh: "yes" })).toEqual({
      apiToken: "",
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
