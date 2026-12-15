import type { UsageReport } from "@shared/types";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settingsStore } from "@/lib/settings";
import { openApiDocument } from "../../worker/openapi";
import { jsonResponse, mockApi, renderRoute } from "./fixtures";

const hourAgo = (h: number) => {
  const d = new Date(Date.now() - h * 3_600_000);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
};

const REPORT: UsageReport = {
  from: hourAgo(24 * 7),
  to: new Date().toISOString(),
  tokens: [
    {
      id: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
      name: "CRM sync",
      prefix: "ms_Ab3x",
      revoked: false,
      createdAt: "2026-12-01T09:00:00.000Z",
      lastUsedAt: hourAgo(1),
    },
    {
      id: "1c8b7f4f-62d3-4f1f-9e3b-7d2f0c4f5b21",
      name: "Old import",
      prefix: "ms_Zz9q",
      revoked: true,
      createdAt: "2026-12-02T09:00:00.000Z",
      lastUsedAt: hourAgo(30),
    },
  ],
  buckets: [
    {
      hour: hourAgo(2),
      tokenId: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
      endpoint: "check",
      calls: 6,
      ok: 5,
      errors: 1,
      cached: 2,
    },
    {
      hour: hourAgo(30),
      tokenId: "1c8b7f4f-62d3-4f1f-9e3b-7d2f0c4f5b21",
      endpoint: "check",
      calls: 2,
      ok: 2,
      errors: 0,
      cached: 0,
    },
    {
      hour: hourAgo(3),
      tokenId: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
      endpoint: "history",
      calls: 4,
      ok: 4,
      errors: 0,
      cached: 0,
    },
  ],
  outcomes: [
    { tokenId: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10", endpoint: "check", outcome: "ok", calls: 5 },
    {
      tokenId: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
      endpoint: "check",
      outcome: "INVALID_EMAIL",
      calls: 1,
    },
    { tokenId: "1c8b7f4f-62d3-4f1f-9e3b-7d2f0c4f5b21", endpoint: "check", outcome: "ok", calls: 2 },
    {
      tokenId: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
      endpoint: "history",
      outcome: "ok",
      calls: 4,
    },
  ],
};

const usageRequests: URL[] = [];
function mockUsage(
  handler: (url: URL) => Response | Promise<Response> = () => jsonResponse(REPORT),
) {
  usageRequests.length = 0;
  return mockApi({
    "/api/openapi.json": () => jsonResponse(openApiDocument),
    "/api/usage": (url) => {
      usageRequests.push(url);
      return handler(url);
    },
  });
}

const tile = (label: string) => screen.getByRole("group", { name: label });
const span = (url: URL | undefined) =>
  url
    ? (Date.parse(url.searchParams.get("to") ?? "") -
        Date.parse(url.searchParams.get("from") ?? "")) /
      86_400_000
    : NaN;

beforeEach(() => settingsStore.reload());
afterEach(() => vi.restoreAllMocks());

describe("API usage tab", () => {
  it("switches between the reference and usage tabs", async () => {
    mockUsage();
    await renderRoute("/api");
    const nav = screen.getByRole("navigation", { name: "API sections" });
    expect(within(nav).getByRole("link", { name: "Reference" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await userEvent.click(within(nav).getByRole("link", { name: "Usage" }));
    expect(await screen.findByRole("heading", { name: "Calls over time" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Usage" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // The page title covers both tabs.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^API$/);
  });

  it("shows tiles, the ranking and outcomes for checks by default", async () => {
    mockUsage();
    await renderRoute("/api?view=usage");
    expect(await screen.findByRole("heading", { name: "Calls over time" })).toBeInTheDocument();
    expect(within(tile("Calls")).getByText("8")).toBeInTheDocument();
    expect(within(tile("Success rate")).getByText("88%")).toBeInTheDocument();
    expect(within(tile("Errors")).getByText("1")).toBeInTheDocument();
    expect(within(tile("Cache hits")).getByText("29%")).toBeInTheDocument();

    const ranking = screen.getByRole("table", { name: "Calls by token" });
    const rows = within(ranking).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]?.textContent)).toEqual([
      expect.stringContaining("CRM sync"),
      expect.stringContaining("Old import"),
    ]);
    expect(within(rows[1] as HTMLElement).getByText("Revoked")).toBeInTheDocument();

    const outcomes = screen.getByRole("table", { name: "Outcomes" });
    expect(within(outcomes).getByText("INVALID_EMAIL")).toBeInTheDocument();

    expect(usageRequests).toHaveLength(1);
    expect(usageRequests[0]?.searchParams.has("tokens")).toBe(false);
    expect(span(usageRequests[0])).toBeGreaterThan(6);
    expect(span(usageRequests[0])).toBeLessThanOrEqual(7);
  });

  it("reads the filters from the URL", async () => {
    mockUsage();
    await renderRoute("/api?view=usage&range=30d&kind=history");
    expect(await screen.findByRole("button", { name: "30 days" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "History" })).toHaveAttribute("aria-pressed", "true");
    expect(within(tile("Calls")).getByText("4")).toBeInTheDocument();
    expect(within(tile("Cache hits")).getByText("—")).toBeInTheDocument();
    expect(span(usageRequests[0])).toBeGreaterThan(29);
  });

  it("refetches when the range changes", async () => {
    mockUsage();
    await renderRoute("/api?view=usage");
    await screen.findByRole("heading", { name: "Calls over time" });
    await userEvent.click(screen.getByRole("button", { name: "Last 24 hours" }));
    await waitFor(() => expect(usageRequests).toHaveLength(2));
    expect(span(usageRequests[1])).toBe(1);
    expect(screen.getByRole("button", { name: "Last 24 hours" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("refreshes preset ranges every minute, but not custom ones", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      mockUsage();
      await renderRoute("/api?view=usage&range=24h");
      await screen.findByRole("heading", { name: "Calls over time" });
      expect(usageRequests).toHaveLength(1);
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      await waitFor(() => expect(usageRequests).toHaveLength(2));
      expect(screen.getByRole("heading", { name: "Calls over time" })).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Custom range" }));
      await waitFor(() => expect(usageRequests).toHaveLength(3));
      await act(async () => {
        vi.advanceTimersByTime(120_000);
      });
      expect(usageRequests).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an inline error and makes no request for a bad custom range", async () => {
    mockUsage();
    await renderRoute("/api?view=usage&range=custom&from=2026-12-10&to=2026-12-01");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Start date must be before the end date",
    );
    expect(screen.getByLabelText("From")).toHaveAttribute("aria-invalid", "true");
    expect(usageRequests).toHaveLength(0);
  });

  it("filters by token by name", async () => {
    mockUsage();
    await renderRoute("/api?view=usage");
    await screen.findByRole("heading", { name: "Calls over time" });
    await userEvent.click(screen.getByRole("button", { name: /Tokens: All tokens/ }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Old import/ }));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: /Tokens: Old import/ })).toBeInTheDocument();
    expect(within(tile("Calls")).getByText("2")).toBeInTheDocument();
    const ranking = screen.getByRole("table", { name: "Calls by token" });
    expect(within(ranking).queryByText("CRM sync")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "All calls" }));
    // Token and call-type filters work on the loaded report: no new request.
    expect(usageRequests).toHaveLength(1);
  });

  it("offers the chart as a table", async () => {
    mockUsage();
    await renderRoute("/api?view=usage");
    await screen.findByRole("heading", { name: "Calls over time" });
    await userEvent.click(screen.getByRole("button", { name: "Show as table" }));
    const table = screen.getByRole("table", { name: "Calls over time" });
    const header = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(header).toEqual(["Time", "CRM sync", "Old import (revoked)", "Total"]);
    const totals = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell").at(-1)?.textContent);
    expect(totals.filter((t) => t !== "0")).toEqual(["2", "6"]);
  });

  it("says when there are no calls in the range", async () => {
    mockUsage(() => jsonResponse({ ...REPORT, buckets: [], outcomes: [] }));
    await renderRoute("/api?view=usage");
    expect(await screen.findByText("No API calls in this range")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "7 days" })).toBeInTheDocument();
  });

  it("keeps the filters and points to Settings when no token is in range", async () => {
    mockUsage(() => jsonResponse({ ...REPORT, tokens: [], buckets: [], outcomes: [] }));
    await renderRoute("/api?view=usage");
    expect(await screen.findByText("No tokens to show")).toBeInTheDocument();
    // Revoked tokens with older calls must stay reachable: the range filter stays.
    expect(screen.getByRole("button", { name: "90 days" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Generate a token" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("shows an error with a retry", async () => {
    let fail = true;
    mockUsage(() =>
      fail
        ? jsonResponse({ error: { code: "INTERNAL", message: "boom" } }, 500)
        : jsonResponse(REPORT),
    );
    await renderRoute("/api?view=usage");
    expect(await screen.findByText("Couldn't load API usage")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByRole("heading", { name: "Calls over time" })).toBeInTheDocument();
  });
});
