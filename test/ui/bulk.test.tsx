import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { historyStore } from "@/hooks/useHistory";
import { settingsStore } from "@/lib/settings";
import { jsonResponse, makeResult, mockApi } from "./fixtures";

function renderBulk() {
  return render(
    <MemoryRouter initialEntries={["/bulk"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const textarea = () => screen.getByLabelText("Addresses");

beforeEach(() => {
  settingsStore.reload();
  historyStore.reload();
});

describe("Bulk view", () => {
  it("shows pre-flight counts and the invalid list", async () => {
    mockApi({});
    renderBulk();
    fireEvent.change(textarea(), {
      target: { value: "a@example.com\nA@example.com\nbad\nb@example.com" },
    });
    const stats = screen.getByRole("region", { name: "Pre-flight check" });
    const value = (label: string) => within(stats).getByText(label).nextElementSibling?.textContent;
    expect(value("Total")).toBe("4");
    expect(value("Valid")).toBe("2");
    expect(value("Invalid")).toBe("1");
    expect(value("Duplicates")).toBe("1");
    expect(screen.getByRole("button", { name: "Check 2 addresses" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: /1 invalid entry will be skipped/ }));
    expect(screen.getByText("bad")).toBeInTheDocument();
  });

  it("disables Start with nothing valid", () => {
    mockApi({});
    renderBulk();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  });

  it("runs, reports progress and shows results with verdict counts", async () => {
    vi.useFakeTimers();
    settingsStore.set({ apiToken: "", bulkDelayMs: 250, defaultFresh: false });
    mockApi({
      "/api/check": (url) => {
        const email = url.searchParams.get("email") ?? "";
        return email.startsWith("bad")
          ? jsonResponse(
              makeResult({
                email,
                verdict: "undeliverable",
                reason: "Mailbox not found",
                score: 0.1,
              }),
            )
          : jsonResponse(makeResult({ email }));
      },
    });
    renderBulk();
    fireEvent.change(textarea(), {
      target: { value: "good@example.com, bad@example.com; good2@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check 3 addresses" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(textarea()).toBeDisabled();
    expect(screen.getByText("Checked 1 of 3.")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "33");

    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(screen.getByText("Finished. Checked 3 of 3.")).toBeInTheDocument();
    const summary = screen.getByRole("list", { name: "Summary by verdict" });
    expect(within(summary).getByText("Deliverable").parentElement).toHaveTextContent(
      "Deliverable2",
    );
    expect(within(summary).getByText("Undeliverable").parentElement).toHaveTextContent(
      "Undeliverable1",
    );
    expect(screen.getAllByRole("row")).toHaveLength(4);
    // Bulk results don't flood History.
    expect(historyStore.get()).toHaveLength(0);
  });

  it("filters and sorts results", async () => {
    vi.useFakeTimers();
    settingsStore.set({ apiToken: "", bulkDelayMs: 250, defaultFresh: false });
    mockApi({
      "/api/check": (url) => {
        const email = url.searchParams.get("email") ?? "";
        const score = email.startsWith("z") ? 0.9 : 0.2;
        return jsonResponse(
          makeResult({ email, score, verdict: email.startsWith("m") ? "risky" : "deliverable" }),
        );
      },
    });
    renderBulk();
    fireEvent.change(textarea(), {
      target: { value: "m@example.com\nz@example.com\na@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check 3 addresses" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    const emails = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[1]?.textContent);
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "email" } });
    expect(emails()).toEqual(["a@example.com", "m@example.com", "z@example.com"]);
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "score" } });
    expect(emails()[0]).toBe("z@example.com");
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "risky" } });
    expect(emails()).toEqual(["m@example.com"]);
  });

  it("shows a 429 countdown in the status text", async () => {
    vi.useFakeTimers();
    let first = true;
    mockApi({
      "/api/check": (url) => {
        if (first) {
          first = false;
          return jsonResponse({ error: { code: "RATE_LIMITED", message: "x" } }, 429, {
            "Retry-After": "5",
          });
        }
        return jsonResponse(makeResult({ email: url.searchParams.get("email") ?? "" }));
      },
    });
    renderBulk();
    fireEvent.change(textarea(), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Check 1 address" }));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const live = screen.getByText(/Rate limited — waiting 5 s before resuming/);
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Resuming in 5 s")).toHaveAttribute("aria-hidden", "true");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByText("Resuming in 3 s")).toBeInTheDocument();
    // The announced text doesn't tick.
    expect(live).toHaveTextContent("Rate limited — waiting 5 s before resuming");
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(screen.getByText("Finished. Checked 1 of 1.")).toBeInTheDocument();
  });

  it("shows an overall alert with a Settings link when the run aborts on auth", async () => {
    vi.useFakeTimers();
    mockApi({
      "/api/check": () => jsonResponse({ error: { code: "UNAUTHORIZED", message: "x" } }, 401),
    });
    renderBulk();
    fireEvent.change(textarea(), { target: { value: "a@example.com\nb@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Check 2 addresses" }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The run stopped");
    expect(within(alert).getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    // The row that hit 401 was never checked, so Resume retries it too.
    expect(screen.queryByText("Error")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume remaining 2" })).toBeInTheDocument();
  });

  it("loads addresses from a chosen file", async () => {
    mockApi({});
    const user = userEvent.setup();
    const { container } = renderBulk();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");
    await user.upload(
      input,
      new File(["x@example.com\ny@example.com"], "list.txt", { type: "text/plain" }),
    );
    expect(await screen.findByDisplayValue(/x@example.com\s+y@example.com/)).toBeInTheDocument();
  });

  it("rejects files that are too big or of the wrong type", async () => {
    mockApi({});
    const user = userEvent.setup({ applyAccept: false });
    const { container } = renderBulk();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");
    await user.upload(input, new File(["x"], "photo.png", { type: "image/png" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't a .txt or .csv file");
    const big = new File(["a".repeat(1024 * 1024 + 1)], "big.csv", { type: "text/csv" });
    await user.upload(input, big);
    expect(await screen.findByRole("alert")).toHaveTextContent("larger than 1 MB");
  });

  it("renders cards instead of a table on mobile", async () => {
    const { installMatchMedia } = await import("./media");
    installMatchMedia({ width: 375 });
    vi.useFakeTimers();
    mockApi({
      "/api/check": (url) =>
        jsonResponse(makeResult({ email: url.searchParams.get("email") ?? "" })),
    });
    renderBulk();
    fireEvent.change(textarea(), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Check 1 address" }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Bulk results" })).getByText("a@example.com"),
    ).toBeInTheDocument();
  });
});
