import type { CheckResult } from "@shared/types";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { AppRoutes } from "@/App";

export function makeResult(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    email: "postmaster@gmail.com",
    verdict: "deliverable",
    reason: "Mailbox exists",
    score: 0.48,
    didYouMean: null,
    checks: {
      formatValid: true,
      mxFound: true,
      smtpCheck: true,
      catchAll: false,
      role: true,
      disposable: false,
      free: true,
    },
    user: "postmaster",
    domain: "gmail.com",
    cached: false,
    checkedAt: "2026-12-15T10:00:00.000Z",
    raw: { email: "postmaster@gmail.com", smtp_check: true },
    ...overrides,
  };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export const HEALTHY = { status: "ok", version: "2026.12.0", upstream: "reachable" };

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/** Routes fetch by pathname; /api/health is always healthy unless overridden. */
export function mockApi(handlers: Record<string, Handler>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      "http://localhost",
    );
    const handler =
      handlers[url.pathname] ??
      (url.pathname === "/api/health" ? () => jsonResponse(HEALTHY) : undefined);
    if (!handler) throw new Error(`unexpected fetch ${url.pathname}`);
    return handler(url, init);
  });
}

const ROUTE_MODULES = () =>
  Promise.all([
    import("@/routes/Bulk"),
    import("@/routes/History"),
    import("@/routes/Api"),
    import("@/routes/Settings"),
    import("@/routes/NotFound"),
  ]);

/** Renders the app at `path` and waits for lazily loaded routes (works with fake timers). */
export async function renderRoute(path: string) {
  await ROUTE_MODULES();
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  for (let i = 0; i < 10 && screen.queryByText("Loading page…"); i++) {
    await act(async () => {
      await ROUTE_MODULES();
    });
  }
  return utils;
}
