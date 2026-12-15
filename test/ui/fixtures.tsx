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

export const SIGNED_IN = { authenticated: true, username: "admin", loginEnabled: true };
export const SIGNED_OUT = { authenticated: false, username: null, loginEnabled: true };

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/**
 * Routes fetch by pathname. Unless overridden, /api/health is healthy,
 * /api/auth/session reports a signed-in admin and there are no API tokens.
 */
export function mockApi(handlers: Record<string, Handler>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      "http://localhost",
    );
    const defaults: Record<string, Handler> = {
      "/api/health": () => jsonResponse(HEALTHY),
      "/api/auth/session": () => jsonResponse(SIGNED_IN),
      "/api/tokens": () => jsonResponse({ tokens: [] }),
    };
    const handler = handlers[url.pathname] ?? defaults[url.pathname];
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
    import("@/routes/Login"),
  ]);

/** Renders the app at `path` and waits for lazily loaded routes (works with fake timers). */
export async function renderRoute(path: string) {
  await ROUTE_MODULES();
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  // Wait out the session check and lazy route loading (microtasks only, so fake timers are fine).
  const pending = () =>
    screen.queryByText("Loading page…") ?? screen.queryByText("Checking sign-in…");
  // Always flush once so the session (and with it the navigation) has loaded.
  await act(async () => {
    await ROUTE_MODULES();
  });
  for (let i = 0; i < 20 && pending(); i++) {
    await act(async () => {
      await ROUTE_MODULES();
    });
  }
  return utils;
}
