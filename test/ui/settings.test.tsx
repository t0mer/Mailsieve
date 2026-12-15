import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { settingsStore } from "@/lib/settings";
import { jsonResponse, mockApi, renderRoute } from "./fixtures";

function renderSettings() {
  return renderRoute("/settings");
}

beforeEach(() => {
  settingsStore.reload();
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

const TOKEN = {
  id: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
  name: "CRM sync",
  prefix: "ms_Ab3x",
  createdAt: "2026-12-15T09:30:00.000Z",
  lastUsedAt: null,
};

describe("API tokens", () => {
  const card = () =>
    screen.getByRole("heading", { name: "API tokens" }).closest("[data-slot=card]") as HTMLElement;

  it("shows a loading state, then the empty state", async () => {
    let release: () => void = () => {};
    mockApi({
      "/api/tokens": () =>
        new Promise<Response>((r) => (release = () => r(jsonResponse({ tokens: [] })))),
    });
    await renderSettings();
    expect(within(card()).getByText("Loading API tokens…")).toBeInTheDocument();
    release();
    expect(await within(card()).findByText("No tokens yet")).toBeInTheDocument();
  });

  it("lists tokens by name and prefix only", async () => {
    mockApi({
      "/api/tokens": () =>
        jsonResponse({ tokens: [{ ...TOKEN, lastUsedAt: "2026-12-15T10:00:00.000Z" }] }),
    });
    await renderSettings();
    const list = await within(card()).findByRole("list", { name: "API tokens" });
    expect(list).toHaveTextContent("CRM sync");
    expect(list).toHaveTextContent("ms_Ab3x…");
    expect(list).not.toHaveTextContent("Last used never");
  });

  it("generates a token, shows it once, and hides it after Done", async () => {
    const secret = "ms_Ab3xSECRETSECRETSECRETSECRETSECRETSECRET1";
    const posts: unknown[] = [];
    mockApi({
      "/api/tokens": (_url, init) => {
        if (init?.method === "POST") {
          posts.push(JSON.parse(String(init.body)));
          return jsonResponse({ token: secret, entry: TOKEN });
        }
        return jsonResponse({ tokens: [] });
      },
    });
    const user = userEvent.setup();
    await renderSettings();
    await within(card()).findByText("No tokens yet");

    await user.click(within(card()).getByRole("button", { name: "Generate token" }));
    expect(within(card()).getByRole("alert")).toHaveTextContent("Give the token a name");
    expect(posts).toEqual([]);

    await user.type(within(card()).getByLabelText("Token name"), "  CRM sync ");
    await user.click(within(card()).getByRole("button", { name: "Generate token" }));
    expect(posts).toEqual([{ name: "CRM sync" }]);
    const shown = await within(card()).findByRole("region", { name: "New API token" });
    expect(shown).toHaveTextContent(secret);
    const panel = within(card()).getByRole("group", { name: "New token CRM sync" });
    expect(panel).toHaveTextContent(/you won.t see it again/);
    // Screen readers hear that a token was created, but not the token itself.
    const announced = within(card())
      .getAllByRole("status")
      .map((s) => s.textContent ?? "")
      .join(" ");
    expect(announced).toContain('Token "CRM sync" created');
    expect(announced).not.toContain(secret);
    expect(within(card()).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(card()).getByRole("list", { name: "API tokens" })).toHaveTextContent("CRM sync");
    expect(within(card()).getByLabelText("Token name")).toHaveValue("");

    await user.click(within(card()).getByRole("button", { name: "Copy: New API token" }));
    expect(await navigator.clipboard.readText()).toBe(secret);

    await user.click(within(card()).getByRole("button", { name: "Done" }));
    expect(screen.queryByText(secret)).not.toBeInTheDocument();
    expect(JSON.stringify(localStorage)).not.toContain(secret);
  });

  it("shows the server's reason when a token can't be created", async () => {
    mockApi({
      "/api/tokens": (_url, init) =>
        init?.method === "POST"
          ? new Response(
              JSON.stringify({
                error: { code: "INVALID_REQUEST", message: "You can have at most 20 tokens." },
              }),
              { status: 400, headers: { "Content-Type": "application/json" } },
            )
          : jsonResponse({ tokens: [] }),
    });
    const user = userEvent.setup();
    await renderSettings();
    await user.type(await within(card()).findByLabelText("Token name"), "one more");
    await user.click(within(card()).getByRole("button", { name: "Generate token" }));
    expect(await within(card()).findByRole("alert")).toHaveTextContent(
      "You can have at most 20 tokens.",
    );
  });

  it("revokes a token after confirmation", async () => {
    let tokens = [TOKEN];
    const fetchSpy = mockApi({
      "/api/tokens": () => jsonResponse({ tokens }),
      [`/api/tokens/${TOKEN.id}`]: () => {
        tokens = [];
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    await renderSettings();
    await user.click(await within(card()).findByRole("button", { name: "Revoke CRM sync" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke token" }),
    );
    expect(await within(card()).findByText("No tokens yet")).toBeInTheDocument();
    const del = fetchSpy.mock.calls.find(([url]) => String(url).endsWith(TOKEN.id));
    expect(del?.[1]?.method).toBe("DELETE");
  });

  it("clears a just-created token's panel when it is revoked, and keeps focus in the card", async () => {
    const secret = "ms_Ab3xSECRETSECRETSECRETSECRETSECRETSECRET1";
    let tokens: (typeof TOKEN)[] = [];
    mockApi({
      "/api/tokens": (_url, init) => {
        if (init?.method === "POST") {
          tokens = [TOKEN];
          return jsonResponse({ token: secret, entry: TOKEN });
        }
        return jsonResponse({ tokens });
      },
      [`/api/tokens/${TOKEN.id}`]: () => new Response(null, { status: 204 }),
    });
    const user = userEvent.setup();
    await renderSettings();
    await user.type(await within(card()).findByLabelText("Token name"), "CRM sync");
    await user.click(within(card()).getByRole("button", { name: "Generate token" }));
    await within(card()).findByRole("region", { name: "New API token" });

    await user.click(within(card()).getByRole("button", { name: "Revoke CRM sync" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke token" }),
    );
    await within(card()).findByText("No tokens yet");
    expect(screen.queryByText(secret)).not.toBeInTheDocument();
    await waitFor(() => expect(within(card()).getByLabelText("Token name")).toHaveFocus());
  });

  it("keeps the token and reports the error when a revoke fails", async () => {
    mockApi({
      "/api/tokens": () => jsonResponse({ tokens: [TOKEN] }),
      [`/api/tokens/${TOKEN.id}`]: () => new Response("boom", { status: 500 }),
    });
    const user = userEvent.setup();
    await renderSettings();
    await user.click(await within(card()).findByRole("button", { name: "Revoke CRM sync" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke token" }),
    );
    expect(
      await screen.findByText("The server hit an unexpected error. Please try again."),
    ).toBeInTheDocument();
    expect(within(card()).getByRole("list", { name: "API tokens" })).toHaveTextContent("CRM sync");
  });

  it("shows an error state with retry", async () => {
    let fail = true;
    mockApi({
      "/api/tokens": () =>
        fail ? new Response("boom", { status: 500 }) : jsonResponse({ tokens: [TOKEN] }),
    });
    const user = userEvent.setup();
    await renderSettings();
    expect(await within(card()).findByText("Couldn't load API tokens")).toBeInTheDocument();
    fail = false;
    await user.click(within(card()).getByRole("button", { name: "Try again" }));
    expect(await within(card()).findByRole("list", { name: "API tokens" })).toHaveTextContent(
      "CRM sync",
    );
  });
});
