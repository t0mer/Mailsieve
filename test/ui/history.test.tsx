import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { HistoryEntry } from "@/hooks/useHistory";
import { csvCell, toCsv } from "@/lib/export";
import { settingsStore } from "@/lib/settings";
import { HEALTHY, jsonResponse, makeResult, renderRoute, SIGNED_IN, SIGNED_OUT } from "./fixtures";
import { installMatchMedia } from "./media";

function entry(id: string, overrides: Parameters<typeof makeResult>[0] = {}): HistoryEntry {
  return { ...makeResult(overrides), id, source: "web" };
}

const SEED: HistoryEntry[] = [
  entry("1", {
    email: "alice@example.org",
    verdict: "deliverable",
    checkedAt: "2026-12-15T09:00:00.000Z",
  }),
  entry("2", {
    email: "bob@example.org",
    verdict: "undeliverable",
    reason: "Mailbox not found",
    checkedAt: "2026-12-14T09:00:00.000Z",
  }),
  entry("3", {
    email: "carol@catchall.test",
    verdict: "risky",
    reason: "Catch-all domain",
    checkedAt: "2026-12-13T09:00:00.000Z",
  }),
];

/** The server-side history the fake API serves and changes. */
let server: HistoryEntry[] = [];
const serverEmails = () => server.map((e) => e.email);

function seed(entries: HistoryEntry[] = SEED) {
  server = entries.map((e) => ({ ...e }));
}

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/** A fake Mailsieve API: signed in, with GET/DELETE /api/history backed by `server`. */
function mockServer(extra: Record<string, Handler> = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    const handler = extra[url.pathname];
    if (handler) return handler(url, init);
    if (url.pathname === "/api/health") return jsonResponse(HEALTHY);
    if (url.pathname === "/api/auth/session") return jsonResponse(SIGNED_IN);
    if (url.pathname === "/api/history") {
      if (method === "DELETE") {
        server = [];
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ entries: server });
    }
    const id = /^\/api\/history\/(.+)$/.exec(url.pathname)?.[1];
    if (id && method === "DELETE") {
      const before = server.length;
      server = server.filter((e) => e.id !== decodeURIComponent(id));
      return server.length < before
        ? new Response(null, { status: 204 })
        : jsonResponse({ error: { code: "NOT_FOUND", message: "x" } }, 404);
    }
    throw new Error(`unexpected fetch ${method} ${url.pathname}`);
  });
}

function renderHistory() {
  return renderRoute("/history");
}

const rowEmails = () =>
  screen
    .getAllByRole("button", { name: /^View details for / })
    .map((b) => b.getAttribute("aria-label")?.replace("View details for ", ""));

beforeEach(() => {
  server = [];
  settingsStore.reload();
});

describe("History view", () => {
  it("shows the empty state with a link to Check", async () => {
    mockServer();
    await renderHistory();
    expect(screen.getByRole("heading", { name: "No checks yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check an address" })).toHaveAttribute("href", "/");
  });

  it("lists entries newest first and can sort oldest first", async () => {
    seed();
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(rowEmails()).toEqual(["alice@example.org", "bob@example.org", "carol@catchall.test"]);
    await user.selectOptions(screen.getByLabelText("Sort by date"), "oldest");
    expect(rowEmails()).toEqual(["carol@catchall.test", "bob@example.org", "alice@example.org"]);
  });

  it("filters by search text and verdict, with a no-match state", async () => {
    seed();
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    await user.type(screen.getByLabelText("Search history"), "catch-all");
    expect(rowEmails()).toEqual(["carol@catchall.test"]);
    expect(screen.getByText(/Showing 1 of 1 check \(filtered from 3\)/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search history"));
    await user.selectOptions(screen.getByLabelText("Verdict"), "undeliverable");
    expect(rowEmails()).toEqual(["bob@example.org"]);

    await user.type(screen.getByLabelText("Search history"), "zzz");
    expect(screen.getByRole("heading", { name: "No matching checks" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rowEmails()).toHaveLength(3);
  });

  it("renders cards instead of a table on mobile", async () => {
    installMatchMedia({ width: 375 });
    seed();
    mockServer();
    await renderHistory();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
    expect(rowEmails()).toHaveLength(3);
  });

  it("deletes a single entry on the server", async () => {
    seed();
    const fetchSpy = mockServer();
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "Delete bob@example.org" }));
    await waitFor(() => expect(rowEmails()).toEqual(["alice@example.org", "carol@catchall.test"]));
    expect(serverEmails()).toEqual(["alice@example.org", "carol@catchall.test"]);
    const call = fetchSpy.mock.calls.find(([url]) => String(url) === "/api/history/2");
    expect(call?.[1]?.method).toBe("DELETE");
  });

  it("keeps the row and shows an error when a delete fails", async () => {
    seed();
    mockServer({
      "/api/history/2": () => jsonResponse({ error: { code: "INTERNAL", message: "x" } }, 500),
    });
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "Delete bob@example.org" }));
    expect(await screen.findByText(/unexpected error/)).toBeInTheDocument();
    expect(rowEmails()).toHaveLength(3);
  });

  it("shows where each check came from", async () => {
    seed([
      entry("1", { email: "a@example.org" }),
      { ...entry("2", { email: "b@example.org" }), source: "api" },
    ]);
    mockServer();
    await renderHistory();
    const [, first, second] = screen.getAllByRole("row");
    if (!first || !second) throw new Error("expected two rows");
    expect(within(first).getByText("Web")).toBeInTheDocument();
    expect(within(second).getByText("API")).toBeInTheDocument();
  });

  it("clears everything only after confirmation", async () => {
    seed();
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    const clear = screen.getByRole("button", { name: "Clear all" });
    await user.click(clear);
    const dialog = await screen.findByRole("alertdialog", { name: "Clear all history?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(server).toHaveLength(3);
    await waitFor(() => expect(clear).toHaveFocus());

    await user.click(clear);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear history" }),
    );
    expect(await screen.findByRole("heading", { name: "No checks yet" })).toBeInTheDocument();
    expect(server).toEqual([]);
  });

  it("opens a detail sheet and re-checks with fresh=1", async () => {
    seed();
    const fetchSpy = mockServer({
      // Like the real Worker: a signed-in check is saved before the response.
      "/api/check": () => {
        const result = makeResult({
          email: "bob@example.org",
          verdict: "deliverable",
          checkedAt: "2026-12-15T12:00:00.000Z",
        });
        server = [{ ...result, id: "new", source: "web" }, ...server];
        return jsonResponse(result);
      },
    });
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for bob@example.org" }));
    const sheet = await screen.findByRole("dialog", { name: "Check details" });
    expect(within(sheet).getByText("Undeliverable")).toBeInTheDocument();

    await user.click(within(sheet).getByRole("button", { name: "Re-check" }));
    expect(await within(sheet).findByText("Deliverable")).toBeInTheDocument();
    const call = fetchSpy.mock.calls.find(([url]) => String(url).startsWith("/api/check"));
    expect(String(call?.[0])).toBe("/api/check?email=bob%40example.org&fresh=1");
    expect(serverEmails()[0]).toBe("bob@example.org");
    // The sheet now shows the new entry; closing it reveals four rows.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(rowEmails()).toHaveLength(4));
  });

  it("says so when a re-check wasn't saved", async () => {
    seed();
    mockServer({ "/api/check": () => jsonResponse(makeResult({ email: "bob@example.org" })) });
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for bob@example.org" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Re-check" }));
    expect(await screen.findByText(/wasn't saved to history/)).toBeInTheDocument();
    expect(within(sheet).getByText("Undeliverable")).toBeInTheDocument();
  });

  it("returns focus to the opening row when the sheet closes", async () => {
    seed();
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    const opener = screen.getByRole("button", { name: "View details for carol@catchall.test" });
    await user.click(opener);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("cancels an in-flight re-check when the entry is deleted", async () => {
    seed();
    let release: (r: Response) => void = () => {};
    const signals: AbortSignal[] = [];
    mockServer({
      "/api/check": (_url, init) => {
        if (init?.signal) signals.push(init.signal);
        return new Promise<Response>((resolve, reject) => {
          release = resolve;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        });
      },
    });
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for bob@example.org" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Re-check" }));
    await user.click(within(sheet).getByRole("button", { name: "Delete entry" }));
    expect(signals[0]?.aborted).toBe(true);
    release(jsonResponse(makeResult({ email: "bob@example.org" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(serverEmails()).toEqual(["alice@example.org", "carol@catchall.test"]);
  });

  it("deletes from the detail sheet and closes it", async () => {
    seed();
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for alice@example.org" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Delete entry" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // The opener row is gone, so focus falls back to <main>.
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    expect(serverEmails()).toEqual(["bob@example.org", "carol@catchall.test"]);
  });

  it("paginates large histories", async () => {
    seed(
      Array.from({ length: 150 }, (_, i) =>
        entry(String(i), {
          email: `u${i}@example.org`,
          checkedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 150 - i)).toISOString(),
        }),
      ),
    );
    mockServer();
    const user = userEvent.setup();
    await renderHistory();
    expect(rowEmails()).toHaveLength(100);
    await user.click(screen.getByRole("button", { name: "Show 50 more" }));
    expect(rowEmails()).toHaveLength(150);
  });

  it("exports the filtered rows", async () => {
    seed();
    mockServer();
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:mock");
    // jsdom has no createObjectURL; install stubs and remove them afterwards.
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    onTestFinished(() => {
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    await renderHistory();
    await user.selectOptions(screen.getByLabelText("Verdict"), "risky");
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(click).toHaveBeenCalledOnce();
    const text = await createObjectURL.mock.calls[0]?.[0].text();
    expect(text?.split("\r\n").filter(Boolean)).toHaveLength(2);
    expect(text).toContain("carol@catchall.test");
  });

  it("shows a loading state, then an error with retry", async () => {
    seed();
    let fail = true;
    mockServer({
      "/api/history": () =>
        fail
          ? jsonResponse({ error: { code: "INTERNAL", message: "x" } }, 500)
          : jsonResponse({ entries: server }),
    });
    const user = userEvent.setup();
    await renderHistory();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load history");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("sends an expired session to the sign-in page", async () => {
    let signedIn = true;
    mockServer({
      "/api/auth/session": () => jsonResponse(signedIn ? SIGNED_IN : SIGNED_OUT),
      "/api/history": () => {
        signedIn = false;
        return jsonResponse({ error: { code: "UNAUTHORIZED", message: "x" } }, 401);
      },
    });
    await renderHistory();
    expect(await screen.findByRole("heading", { name: "Admin sign-in" })).toBeInTheDocument();
  });
});

describe("CSV export", () => {
  it("escapes quotes, commas and newlines", async () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(0.5)).toBe("0.5");
  });

  it("neutralises spreadsheet formulas", async () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+1@example.org")).toBe("'+1@example.org");
    expect(csvCell("-x")).toBe("'-x");
    expect(csvCell("@sum")).toBe("'@sum");
  });

  it("writes a header and one line per result", async () => {
    const csv = toCsv([makeResult()]);
    const [header, row] = csv.split("\r\n");
    expect(header?.startsWith("email,checked_as,verdict,reason,score")).toBe(true);
    expect(row?.startsWith("postmaster@gmail.com,,deliverable,Mailbox exists,0.48")).toBe(true);
  });
});
