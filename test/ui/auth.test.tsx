import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/next-path";
import { jsonResponse, mockApi, renderRoute, SIGNED_IN, SIGNED_OUT } from "./fixtures";

/** The sidebar's navigation (the bottom nav repeats the same links). */
const nav = () => {
  const [first] = screen.getAllByRole("navigation", { name: "Main" });
  if (!first) throw new Error("no main navigation");
  return first;
};

/** Session endpoint that flips to signed-in once /api/auth/login succeeds. */
function mockLogin(loginResponse: () => Response) {
  let signedIn = false;
  return mockApi({
    "/api/auth/session": () => jsonResponse(signedIn ? SIGNED_IN : SIGNED_OUT),
    "/api/auth/login": () => {
      const res = loginResponse();
      if (res.status === 204) signedIn = true;
      return res;
    },
    "/api/history": () => jsonResponse({ entries: [] }),
  });
}

describe("signed out", () => {
  it("shows only Check and Sign in in the navigation", async () => {
    mockApi({ "/api/auth/session": () => jsonResponse(SIGNED_OUT) });
    await renderRoute("/");
    const links = within(nav())
      .getAllByRole("link")
      .map((l) => l.textContent);
    expect(links).toEqual(["Check", "Sign in"]);
    expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it.each(["/bulk", "/history", "/api", "/settings"])(
    "redirects %s to the sign-in page",
    async (path) => {
      mockApi({ "/api/auth/session": () => jsonResponse(SIGNED_OUT) });
      await renderRoute(path);
      expect(await screen.findByRole("heading", { name: "Admin sign-in" })).toBeInTheDocument();
    },
  );

  it("signs in and returns to the page that was asked for", async () => {
    const fetchSpy = mockLogin(() => new Response(null, { status: 204 }));
    const user = userEvent.setup();
    await renderRoute("/history");
    await screen.findByRole("heading", { name: "Admin sign-in" });
    await user.type(screen.getByLabelText("Username"), "  admin ");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("main")).toHaveAccessibleName("History"));
    const call = fetchSpy.mock.calls.find(([url]) => String(url) === "/api/auth/login");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ username: "admin", password: "pw" });
    expect(within(nav()).getByRole("link", { name: "Bulk" })).toBeInTheDocument();
  });

  it("announces a wrong password and clears the field", async () => {
    mockLogin(() =>
      jsonResponse({ error: { code: "UNAUTHORIZED", message: "Wrong username or password" } }, 401),
    );
    const user = userEvent.setup();
    await renderRoute("/login");
    await user.type(screen.getByLabelText("Username"), "admin");
    await user.type(screen.getByLabelText("Password"), "nope");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Wrong username or password.");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-describedby", alert.id);
    expect(screen.getByLabelText("Username")).toHaveFocus();
  });

  it("shows the login rate limit", async () => {
    mockLogin(() =>
      jsonResponse({ error: { code: "RATE_LIMITED", message: "x" } }, 429, { "Retry-After": "60" }),
    );
    const user = userEvent.setup();
    await renderRoute("/login");
    await user.type(screen.getByLabelText("Username"), "admin");
    await user.type(screen.getByLabelText("Password"), "x");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again in 60 seconds.");
  });

  it("asks for both fields before calling the server", async () => {
    const fetchSpy = mockLogin(() => new Response(null, { status: 204 }));
    const user = userEvent.setup();
    await renderRoute("/login");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your username and password.");
    expect(fetchSpy.mock.calls.some(([url]) => String(url) === "/api/auth/login")).toBe(false);
  });

  it("explains when login isn't configured", async () => {
    mockApi({ "/api/auth/session": () => jsonResponse({ ...SIGNED_OUT, loginEnabled: false }) });
    await renderRoute("/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("Login isn't configured");
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });
});

describe("signed in", () => {
  it("skips the sign-in page", async () => {
    mockApi({ "/api/history": () => jsonResponse({ entries: [] }) });
    await renderRoute("/login?next=%2Fhistory");
    await waitFor(() => expect(screen.getByRole("main")).toHaveAccessibleName("History"));
  });

  it("shows an error with retry when the session can't be checked", async () => {
    let fail = true;
    mockApi({
      "/api/auth/session": () => {
        if (fail) throw new TypeError("offline");
        return jsonResponse(SIGNED_IN);
      },
    });
    const user = userEvent.setup();
    await renderRoute("/settings");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Can't check your sign-in");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Account" })).toBeInTheDocument();
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/history", "/history"],
    ["/bulk?x=1", "/bulk?x=1"],
    [null, "/"],
    ["", "/"],
    ["https://evil.example", "/"],
    ["//evil.example/path", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
    ["/login", "/"],
    ["/login?next=/x", "/"],
  ])("%s → %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
