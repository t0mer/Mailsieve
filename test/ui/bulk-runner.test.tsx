import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_NETWORK_FAILURES, useBulkRunner } from "@/hooks/useBulkRunner";
import { settingsStore } from "@/lib/settings";
import { jsonResponse, makeResult } from "./fixtures";

const EMAILS = ["a@example.com", "b@example.com", "c@example.com"];
const OPTIONS = { delayMs: 500, fresh: false };

type Reply = Response | (() => Response | Promise<Response>);

/** Answers /api/check in order; records the time of each call. */
function mockCheck(replies: Reply[] | ((email: string) => Reply)) {
  const calls: { email: string; at: number; signal?: AbortSignal }[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    const email = url.searchParams.get("email") ?? "";
    calls.push({ email, at: Date.now(), signal: init?.signal ?? undefined });
    const reply = Array.isArray(replies) ? replies[calls.length - 1] : replies(email);
    if (!reply) throw new Error(`no reply for call ${calls.length}`);
    return typeof reply === "function" ? reply() : reply.clone();
  });
  return { calls, spy };
}

const ok = (email: string) => jsonResponse(makeResult({ email }));
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers();
  settingsStore.reload();
});

describe("useBulkRunner", () => {
  it("checks sequentially with the configured delay between requests", async () => {
    const { calls } = mockCheck((email) => ok(email));
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await flush();
    expect(calls.map((c) => c.email)).toEqual(["a@example.com"]);

    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(calls).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(calls).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(calls).toHaveLength(3);
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0)).toBe(500);

    expect(result.current.phase).toBe("done");
    expect(result.current.items.map((i) => i.status)).toEqual(["done", "done", "done"]);
    expect(result.current.items[2]?.result?.email).toBe("c@example.com");
  });

  it("pauses after the in-flight request and resumes where it left off", async () => {
    let release: () => void = () => {};
    const { calls } = mockCheck((email) =>
      email === "a@example.com"
        ? () => new Promise<Response>((r) => (release = () => r(ok(email))))
        : ok(email),
    );
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await flush();
    act(() => result.current.pause());
    expect(result.current.pausing).toBe(true);
    expect(result.current.items[0]?.status).toBe("running");

    await act(async () => release());
    await flush();
    expect(result.current.phase).toBe("paused");
    expect(result.current.pausing).toBe(false);
    expect(result.current.items.map((i) => i.status)).toEqual(["done", "pending", "pending"]);

    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(calls).toHaveLength(1);

    act(() => result.current.resume());
    await flush();
    expect(calls.map((c) => c.email)).toEqual(["a@example.com", "b@example.com"]);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(result.current.phase).toBe("done");
  });

  it("cancel aborts the in-flight request and leaves the rest unchecked", async () => {
    const { calls } = mockCheck(
      () => () =>
        new Promise<Response>((_, reject) => {
          const signal = calls.at(-1)?.signal;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await flush();
    act(() => result.current.cancel());
    await flush();
    expect(calls[0]?.signal?.aborted).toBe(true);
    expect(result.current.phase).toBe("cancelled");
    expect(result.current.items.map((i) => i.status)).toEqual(["pending", "pending", "pending"]);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(calls).toHaveLength(1);
  });

  it("cancel during the delay stops before the next request", async () => {
    const { calls } = mockCheck((email) => ok(email));
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await flush();
    act(() => result.current.cancel());
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(calls).toHaveLength(1);
    expect(result.current.phase).toBe("cancelled");
  });

  it("honours Retry-After on 429 and retries the same address", async () => {
    const { calls } = mockCheck([
      ok("a@example.com"),
      jsonResponse({ error: { code: "RATE_LIMITED", message: "slow" } }, 429, {
        "Retry-After": "3",
      }),
      ok("b@example.com"),
      ok("c@example.com"),
    ]);
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(calls).toHaveLength(2);
    expect(result.current.backoff?.seconds).toBe(3);
    expect(result.current.items[1]?.status).toBe("pending");

    await act(() => vi.advanceTimersByTimeAsync(2999));
    expect(calls).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(calls).toHaveLength(3);
    expect(calls[2]?.email).toBe("b@example.com");
    expect(result.current.backoff).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(result.current.phase).toBe("done");
    expect(result.current.items.every((i) => i.status === "done")).toBe(true);
  });

  it("marks per-row errors and keeps going", async () => {
    mockCheck([
      ok("a@example.com"),
      jsonResponse({ error: { code: "UNSUPPORTED_ADDRESS", message: "x" } }, 422),
      ok("c@example.com"),
    ]);
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.phase).toBe("done");
    expect(result.current.items.map((i) => i.status)).toEqual(["done", "error", "done"]);
    expect(result.current.items[1]?.error).toMatch(/can't check this address format/);
  });

  it("aborts the run on UNAUTHORIZED", async () => {
    const { calls } = mockCheck(() =>
      jsonResponse({ error: { code: "UNAUTHORIZED", message: "x" } }, 401),
    );
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(EMAILS, OPTIONS));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(calls).toHaveLength(1);
    expect(result.current.phase).toBe("aborted");
    expect(result.current.abortCode).toBe("UNAUTHORIZED");
  });

  it(`aborts after ${MAX_NETWORK_FAILURES} consecutive network failures`, async () => {
    const emails = Array.from({ length: 6 }, (_, i) => `u${i}@example.com`);
    const { calls } = mockCheck(() => () => {
      throw new TypeError("Failed to fetch");
    });
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(emails, OPTIONS));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(calls).toHaveLength(MAX_NETWORK_FAILURES);
    expect(result.current.phase).toBe("aborted");
    expect(result.current.abortCode).toBe("NETWORK");
  });

  it("retries the same address after a transient network failure", async () => {
    let first = true;
    const { calls } = mockCheck((email) => () => {
      if (first) {
        first = false;
        throw new TypeError("Failed to fetch");
      }
      return ok(email);
    });
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(["a@example.com"], OPTIONS));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(calls.map((c) => c.email)).toEqual(["a@example.com", "a@example.com"]);
    expect(result.current.phase).toBe("done");
    expect(result.current.items[0]?.status).toBe("done");
  });

  it("uses fresh=1 when asked", async () => {
    const { spy } = mockCheck((email) => ok(email));
    const { result } = renderHook(() => useBulkRunner());
    act(() => result.current.start(["a@example.com"], { delayMs: 250, fresh: true }));
    await flush();
    expect(String(spy.mock.calls[0]?.[0])).toBe("/api/check?email=a%40example.com&fresh=1");
  });
});
