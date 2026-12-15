import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckResult } from "@shared/types";
import { ApiError, checkEmail, isAbortError } from "@/lib/api";
import { friendlyError } from "@/lib/error-copy";

export type ItemStatus = "pending" | "running" | "done" | "error";

export interface BulkItem {
  email: string;
  status: ItemStatus;
  result?: CheckResult;
  /** Friendly error message for failed rows. */
  error?: string;
}

export type RunPhase = "idle" | "running" | "paused" | "cancelled" | "done" | "aborted";

export interface BulkRunnerState {
  items: BulkItem[];
  phase: RunPhase;
  /** Set while waiting out a 429: seconds to wait and when the wait started. */
  backoff: { seconds: number; startedAt: number } | null;
  /** Why the whole run stopped early (phase "aborted"). */
  abortReason: string | null;
  abortCode: "UNAUTHORIZED" | "NETWORK" | null;
  /** Pause requested; takes effect after the in-flight request. */
  pausing: boolean;
}

export interface BulkRunnerOptions {
  delayMs: number;
  fresh: boolean;
}

/** Consecutive network failures after which the run is aborted. */
export const MAX_NETWORK_FAILURES = 3;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

const INITIAL: BulkRunnerState = {
  items: [],
  phase: "idle",
  backoff: null,
  abortReason: null,
  abortCode: null,
  pausing: false,
};

/**
 * Sequential bulk checker: concurrency 1, `delayMs` between requests, honours
 * Retry-After on 429 by waiting and retrying the same address. Pause takes
 * effect after the in-flight request; Cancel aborts it.
 */
export function useBulkRunner() {
  const [state, setState] = useState<BulkRunnerState>(INITIAL);
  const itemsRef = useRef<BulkItem[]>([]);
  const controllerRef = useRef<AbortController | null>(null);
  const pauseRef = useRef(false);
  const optionsRef = useRef<BulkRunnerOptions>({ delayMs: 500, fresh: false });

  const commit = useCallback((patch: Partial<BulkRunnerState>) => {
    setState((current) => ({ ...current, ...patch, items: itemsRef.current }));
  }, []);

  const updateItem = useCallback(
    (index: number, patch: Partial<BulkItem>) => {
      itemsRef.current = itemsRef.current.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      );
      commit({});
    },
    [commit],
  );

  const loop = useCallback(async () => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    let networkFailures = 0;
    let first = true;

    try {
      for (;;) {
        const index = itemsRef.current.findIndex((item) => item.status === "pending");
        if (index === -1) {
          commit({ phase: "done", backoff: null, pausing: false });
          return;
        }
        if (pauseRef.current) {
          commit({ phase: "paused", backoff: null, pausing: false });
          return;
        }
        if (!first) await sleep(optionsRef.current.delayMs, signal);
        first = false;
        if (pauseRef.current) {
          commit({ phase: "paused", backoff: null, pausing: false });
          return;
        }

        const email = itemsRef.current[index]?.email ?? "";
        updateItem(index, { status: "running" });
        try {
          const result = await checkEmail(email, { fresh: optionsRef.current.fresh, signal });
          networkFailures = 0;
          updateItem(index, { status: "done", result });
        } catch (error) {
          if (isAbortError(error) || signal.aborted) throw error;
          if (error instanceof ApiError && error.code === "RATE_LIMITED") {
            // Wait out the limit, then retry the same address.
            const seconds = error.retryAfter ?? 60;
            updateItem(index, { status: "pending" });
            commit({ backoff: { seconds, startedAt: Date.now() } });
            await sleep(seconds * 1000, signal);
            commit({ backoff: null });
            first = true;
            continue;
          }
          const message = friendlyError(error).message;
          if (error instanceof ApiError && error.code === "UNAUTHORIZED") {
            // Never actually checked: keep it pending so "Resume" retries it.
            updateItem(index, { status: "pending" });
            commit({
              phase: "aborted",
              abortReason: message,
              abortCode: "UNAUTHORIZED",
              pausing: false,
            });
            return;
          }
          if (error instanceof ApiError && error.code === "NETWORK") {
            // Transient: retry the same address (after the usual delay) up to the limit.
            updateItem(index, { status: "pending" });
            networkFailures += 1;
            if (networkFailures >= MAX_NETWORK_FAILURES) {
              commit({
                phase: "aborted",
                abortReason: "Lost connection to Mailsieve. The run was stopped.",
                abortCode: "NETWORK",
                pausing: false,
              });
              return;
            }
            continue;
          }
          updateItem(index, { status: "error", error: message });
        }
      }
    } catch (error) {
      if (!isAbortError(error)) throw error;
      // Cancelled: the in-flight row goes back to pending so it isn't shown as running.
      itemsRef.current = itemsRef.current.map((item) =>
        item.status === "running" ? { ...item, status: "pending" } : item,
      );
      commit({ phase: "cancelled", backoff: null, pausing: false });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [commit, updateItem]);

  const start = useCallback(
    (emails: string[], options: BulkRunnerOptions) => {
      controllerRef.current?.abort();
      optionsRef.current = options;
      pauseRef.current = false;
      itemsRef.current = emails.map((email) => ({ email, status: "pending" }));
      setState({
        items: itemsRef.current,
        phase: "running",
        backoff: null,
        abortReason: null,
        abortCode: null,
        pausing: false,
      });
      void loop();
    },
    [loop],
  );

  const pause = useCallback(() => {
    pauseRef.current = true;
    commit({ pausing: true });
  }, [commit]);

  const resume = useCallback(() => {
    if (controllerRef.current) {
      // Still finishing the in-flight request: just keep going.
      pauseRef.current = false;
      commit({ phase: "running", pausing: false, abortReason: null, abortCode: null });
      return;
    }
    pauseRef.current = false;
    commit({ phase: "running", pausing: false, abortReason: null, abortCode: null });
    void loop();
  }, [commit, loop]);

  const cancel = useCallback(() => {
    pauseRef.current = false;
    if (controllerRef.current) controllerRef.current.abort();
    else commit({ phase: "cancelled", backoff: null, pausing: false });
  }, [commit]);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    itemsRef.current = [];
    setState(INITIAL);
  }, []);

  // Stop the run when the view unmounts.
  useEffect(() => () => controllerRef.current?.abort(), []);

  return { ...state, start, pause, resume, cancel, reset };
}
