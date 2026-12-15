import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AppRoutes } from "@/App";
import { historyStore, type HistoryEntry } from "@/hooks/useHistory";
import { csvCell, toCsv } from "@/lib/export";
import { settingsStore } from "@/lib/settings";
import { jsonResponse, makeResult, mockApi } from "./fixtures";
import { installMatchMedia } from "./media";

function entry(id: string, overrides: Parameters<typeof makeResult>[0] = {}): HistoryEntry {
  return { ...makeResult(overrides), id };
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

function seed(entries: HistoryEntry[] = SEED) {
  localStorage.setItem("mailsieve-history", JSON.stringify(entries));
  historyStore.reload();
}

function renderHistory() {
  return render(
    <MemoryRouter initialEntries={["/history"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const rowEmails = () =>
  screen
    .getAllByRole("button", { name: /^View details for / })
    .map((b) => b.getAttribute("aria-label")?.replace("View details for ", ""));

beforeEach(() => {
  historyStore.reload();
  settingsStore.reload();
});

describe("History view", () => {
  it("shows the empty state with a link to Check", () => {
    mockApi({});
    renderHistory();
    expect(screen.getByRole("heading", { name: "No checks yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check an address" })).toHaveAttribute("href", "/");
  });

  it("lists entries newest first and can sort oldest first", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(rowEmails()).toEqual(["alice@example.org", "bob@example.org", "carol@catchall.test"]);
    await user.selectOptions(screen.getByLabelText("Sort by date"), "oldest");
    expect(rowEmails()).toEqual(["carol@catchall.test", "bob@example.org", "alice@example.org"]);
  });

  it("filters by search text and verdict, with a no-match state", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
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

  it("renders cards instead of a table on mobile", () => {
    installMatchMedia({ width: 375 });
    seed();
    mockApi({});
    renderHistory();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
    expect(rowEmails()).toHaveLength(3);
  });

  it("deletes a single entry and can undo", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
    await user.click(screen.getByRole("button", { name: "Delete bob@example.org" }));
    expect(rowEmails()).toEqual(["alice@example.org", "carol@catchall.test"]);
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(rowEmails()).toEqual(["alice@example.org", "bob@example.org", "carol@catchall.test"]);
  });

  it("clears everything only after confirmation", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
    const clear = screen.getByRole("button", { name: "Clear all" });
    await user.click(clear);
    const dialog = await screen.findByRole("alertdialog", { name: "Clear all history?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(historyStore.get()).toHaveLength(3);
    await waitFor(() => expect(clear).toHaveFocus());

    await user.click(clear);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear history" }),
    );
    expect(historyStore.get()).toEqual([]);
    expect(await screen.findByRole("heading", { name: "No checks yet" })).toBeInTheDocument();
  });

  it("opens a detail sheet and re-checks with fresh=1", async () => {
    seed();
    const fetchSpy = mockApi({
      "/api/check": () =>
        jsonResponse(
          makeResult({
            email: "bob@example.org",
            verdict: "deliverable",
            checkedAt: "2026-12-15T12:00:00.000Z",
          }),
        ),
    });
    const user = userEvent.setup();
    renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for bob@example.org" }));
    const sheet = await screen.findByRole("dialog", { name: "Check details" });
    expect(within(sheet).getByText("Undeliverable")).toBeInTheDocument();

    await user.click(within(sheet).getByRole("button", { name: "Re-check" }));
    expect(await within(sheet).findByText("Deliverable")).toBeInTheDocument();
    const call = fetchSpy.mock.calls.find(([url]) => String(url).startsWith("/api/check"));
    expect(String(call?.[0])).toBe("/api/check?email=bob%40example.org&fresh=1");
    expect(historyStore.get()).toHaveLength(4);
    expect(historyStore.get()[0]?.email).toBe("bob@example.org");
  });

  it("returns focus to the opening row when the sheet closes", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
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
    mockApi({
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
    renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for bob@example.org" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Re-check" }));
    await user.click(within(sheet).getByRole("button", { name: "Delete entry" }));
    expect(signals[0]?.aborted).toBe(true);
    release(jsonResponse(makeResult({ email: "bob@example.org" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(historyStore.get().map((e) => e.email)).toEqual([
      "alice@example.org",
      "carol@catchall.test",
    ]);
  });

  it("deletes from the detail sheet and closes it", async () => {
    seed();
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
    await user.click(screen.getByRole("button", { name: "View details for alice@example.org" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Delete entry" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // The opener row is gone, so focus falls back to <main>.
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    expect(historyStore.get().map((e) => e.email)).toEqual([
      "bob@example.org",
      "carol@catchall.test",
    ]);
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
    mockApi({});
    const user = userEvent.setup();
    renderHistory();
    expect(rowEmails()).toHaveLength(100);
    await user.click(screen.getByRole("button", { name: "Show 50 more" }));
    expect(rowEmails()).toHaveLength(150);
  });

  it("exports the filtered rows", async () => {
    seed();
    mockApi({});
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
    renderHistory();
    await user.selectOptions(screen.getByLabelText("Verdict"), "risky");
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(click).toHaveBeenCalledOnce();
    const text = await createObjectURL.mock.calls[0]?.[0].text();
    expect(text?.split("\r\n").filter(Boolean)).toHaveLength(2);
    expect(text).toContain("carol@catchall.test");
  });

  it("shows an error state when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    mockApi({});
    renderHistory();
    expect(screen.getByRole("alert")).toHaveTextContent("Browser storage is unavailable");
  });
});

describe("CSV export", () => {
  it("escapes quotes, commas and newlines", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(0.5)).toBe("0.5");
  });

  it("neutralises spreadsheet formulas", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+1@example.org")).toBe("'+1@example.org");
    expect(csvCell("-x")).toBe("'-x");
    expect(csvCell("@sum")).toBe("'@sum");
  });

  it("writes a header and one line per result", () => {
    const csv = toCsv([makeResult()]);
    const [header, row] = csv.split("\r\n");
    expect(header?.startsWith("email,verdict,reason,score")).toBe(true);
    expect(row?.startsWith("postmaster@gmail.com,deliverable,Mailbox exists,0.48")).toBe(true);
  });
});
