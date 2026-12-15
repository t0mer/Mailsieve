import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { historyStore } from "@/hooks/useHistory";
import { settingsStore } from "@/lib/settings";
import { makeResult, mockApi } from "./fixtures";
import { renderRoute } from "./fixtures";

function renderSettings() {
  return renderRoute("/settings");
}

beforeEach(() => {
  settingsStore.reload();
  historyStore.reload();
});

describe("Settings view", () => {
  it("shows the signed-in account and signs out", async () => {
    const fetchSpy = mockApi({ "/api/auth/logout": () => new Response(null, { status: 204 }) });
    const user = userEvent.setup();
    await renderSettings();
    expect(await screen.findByText("admin")).toBeInTheDocument();
    expect(screen.queryByLabelText("API token")).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /really exists/ })).toBeInTheDocument(),
    );
    const call = fetchSpy.mock.calls.find(([url]) => String(url) === "/api/auth/logout");
    expect(call?.[1]?.method).toBe("POST");
  });

  it("validates and saves the bulk delay", async () => {
    mockApi({});
    const user = userEvent.setup();
    await renderSettings();
    const delay = screen.getByLabelText("Bulk delay (ms)");
    expect(delay).toHaveValue(500);
    await user.clear(delay);
    await user.type(delay, "100");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("between 250 and 60000");
    expect(delay).toHaveAttribute("aria-invalid", "true");
    expect(delay.getAttribute("aria-describedby")).toContain(error.id);
    expect(settingsStore.get().bulkDelayMs).toBe(500);

    await user.clear(delay);
    await user.type(delay, "750");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(settingsStore.get().bulkDelayMs).toBe(750);
  });

  it("toggles the default bypass-cache preference", async () => {
    mockApi({});
    const user = userEvent.setup();
    await renderSettings();
    await user.click(screen.getByRole("switch", { name: "Bypass cache by default" }));
    expect(settingsStore.get().defaultFresh).toBe(true);
  });

  it("selects a theme with radio buttons that mirror the toggle", async () => {
    mockApi({});
    const user = userEvent.setup();
    await renderSettings();
    const group = screen.getByRole("group", { name: "Theme" });
    expect(within(group).getByRole("radio", { name: "System" })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "Dark" }));
    expect(localStorage.getItem("mailsieve-theme")).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("resets all local data after confirmation", async () => {
    settingsStore.set({ bulkDelayMs: 900, defaultFresh: true });
    historyStore.set([{ ...makeResult(), id: "1" }]);
    localStorage.setItem("mailsieve-theme", "dark");
    localStorage.setItem("unrelated-key", "keep");
    mockApi({});
    const user = userEvent.setup();
    await renderSettings();
    await user.click(screen.getByRole("button", { name: "Reset all local data" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Reset everything",
      }),
    );
    expect(historyStore.get()).toEqual([]);
    expect(settingsStore.get()).toEqual({ bulkDelayMs: 500, defaultFresh: false });
    expect(localStorage.getItem("mailsieve-theme")).toBeNull();
    expect(localStorage.getItem("unrelated-key")).toBe("keep");
    await waitFor(() => expect(screen.getByLabelText("Bulk delay (ms)")).toHaveValue(500));
  });

  it("warns when storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    mockApi({});
    await renderSettings();
    expect(screen.getByRole("alert")).toHaveTextContent("Settings can't be saved");
  });
});
