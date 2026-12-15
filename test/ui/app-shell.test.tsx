import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { installMatchMedia } from "./media";

function mockHealth(body: unknown, ok = true) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status: ok ? 200 : 500,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const healthy = { status: "ok", version: "2026.12.0", upstream: "reachable" };

describe("AppShell", () => {
  it("renders landmarks, skip link and the page title", async () => {
    mockHealth(healthy);
    renderAt("/");
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Check an address" })).toBeInTheDocument();
    expect(document.title).toBe("Check an address · Mailsieve");
    expect(await screen.findByText("Upstream reachable")).toBeInTheDocument();
  });

  it("marks the current nav item with aria-current", () => {
    mockHealth(healthy);
    renderAt("/history");
    const navs = screen.getAllByRole("navigation", { name: "Main" });
    for (const nav of navs) {
      expect(within(nav).getByRole("link", { name: "History" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(within(nav).getByRole("link", { name: "Check" })).not.toHaveAttribute("aria-current");
    }
  });

  it("navigates and moves focus to main", async () => {
    mockHealth(healthy);
    const user = userEvent.setup();
    renderAt("/");
    const [sidebarNav] = screen.getAllByRole("navigation", { name: "Main" });
    if (!sidebarNav) throw new Error("navigation missing");
    await user.click(within(sidebarNav).getByRole("link", { name: "Bulk" }));
    expect(screen.getByRole("heading", { level: 1, name: "Bulk check" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("shows a not-found page for unknown paths", () => {
    mockHealth(healthy);
    renderAt("/nope");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Check" })).toHaveAttribute("href", "/");
  });

  it("reports the API as offline when /api/health fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    renderAt("/");
    expect(await screen.findByText("API offline")).toBeInTheDocument();
  });

  it("survives a malformed health body", async () => {
    mockHealth({ status: "ok", version: "x" });
    renderAt("/");
    expect(await screen.findByText("Upstream unreachable")).toBeInTheDocument();
  });

  it("reports an unreachable upstream", async () => {
    mockHealth({ ...healthy, upstream: "unreachable" });
    renderAt("/");
    expect(await screen.findByText("Upstream unreachable")).toBeInTheDocument();
  });

  it("refreshes health every 60 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = mockHealth(healthy);
    renderAt("/");
    await screen.findByText("Upstream reachable");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("persists the desktop sidebar collapse state", async () => {
    mockHealth(healthy);
    const user = userEvent.setup();
    const { unmount } = renderAt("/");
    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(localStorage.getItem("mailsieve-sidebar-collapsed")).toBe("true");
    unmount();

    renderAt("/");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // Collapsed links sit inside a Radix tooltip trigger. Its Slot stringifies a function
    // className, so the link must end up with a plain class list.
    const [sidebarNav] = screen.getAllByRole("navigation", { name: "Main" });
    if (!sidebarNav) throw new Error("navigation missing");
    const checkLink = within(sidebarNav).getByRole("link", { name: "Check" });
    expect(checkLink.className).not.toMatch(/[()"]|=>/);
    expect(checkLink).toHaveClass("rounded-xl", "justify-center");
  });

  it("starts collapsed on tablet without touching the desktop preference", async () => {
    installMatchMedia({ width: 900 });
    mockHealth(healthy);
    const user = userEvent.setup();
    renderAt("/");
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    await user.click(expand);
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
    expect(localStorage.getItem("mailsieve-sidebar-collapsed")).toBeNull();
  });

  it("switches theme from the dropdown", async () => {
    mockHealth(healthy);
    const user = userEvent.setup();
    renderAt("/");
    const [themeButton] = screen.getAllByRole("button", { name: /Theme/ });
    if (!themeButton) throw new Error("theme toggle missing");
    await user.click(themeButton);
    await user.click(await screen.findByRole("menuitemradio", { name: "Dark" }));
    expect(localStorage.getItem("mailsieve-theme")).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });
});
