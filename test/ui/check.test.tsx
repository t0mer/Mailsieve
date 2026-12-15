import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { settingsStore } from "@/lib/settings";
import { renderRoute, jsonResponse, makeResult, mockApi, SIGNED_IN, SIGNED_OUT } from "./fixtures";

function renderCheck() {
  return renderRoute("/");
}

const input = () => screen.getByLabelText("Email address");
const submit = () => screen.getByRole("button", { name: "Check" });

beforeEach(() => {
  settingsStore.reload();
});

describe("Check view", () => {
  it("shows the empty state with example chips", async () => {
    mockApi({});
    await renderCheck();
    expect(screen.getByRole("heading", { name: /really exists/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "postmaster@gmail.com" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "someone@example.com" })).toBeInTheDocument();
  });

  it("uses an accessible email input", async () => {
    mockApi({});
    await renderCheck();
    expect(input()).toHaveAttribute("type", "email");
    expect(input()).toHaveAttribute("autocomplete", "email");
    expect(input()).toHaveAttribute("inputmode", "email");
  });

  it("shows which base address was checked for a +tag address", async () => {
    mockApi({
      "/api/check": () =>
        jsonResponse(
          makeResult({ email: "postmaster+news@gmail.com", checkedAs: "postmaster@gmail.com" }),
        ),
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "postmaster+news@gmail.com{Enter}");
    expect(await screen.findByText(/Checked as/)).toHaveTextContent(
      /Checked as postmaster@gmail\.com\. The \+tag was removed.*not all of them/,
    );
    expect(screen.getByText("postmaster+news@gmail.com")).toBeInTheDocument();
  });

  it("has no checked-as note for a plain address", async () => {
    mockApi({ "/api/check": () => jsonResponse(makeResult()) });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "postmaster@gmail.com{Enter}");
    await screen.findByText("Mailbox exists");
    expect(screen.queryByText(/Checked as/)).not.toBeInTheDocument();
  });

  it("validates client-side and links the error to the input", async () => {
    const fetchSpy = mockApi({});
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "not-an-email");
    await user.click(submit());
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("Enter a valid email address");
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(input()).toHaveAttribute("aria-describedby", error.id);
    expect(input()).toHaveFocus();
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/api/check"))).toBe(false);

    await user.clear(input());
    await user.click(submit());
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an email address.");
  });

  it("goes from loading to a result and records it in history", async () => {
    let resolve: (response: Response) => void = () => {};
    mockApi({ "/api/check": () => new Promise<Response>((r) => (resolve = r)) });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "  postmaster@gmail.com {Enter}");

    expect(screen.getByRole("status", { name: "" })).toBeInTheDocument();
    expect(screen.getByText("Checking address…")).toBeInTheDocument();
    expect(submit().closest("form")).toHaveAttribute("aria-busy", "true");

    await act(async () => resolve(jsonResponse(makeResult({ cached: true }))));

    expect(await screen.findByText("Mailbox exists")).toBeInTheDocument();
    expect(screen.getByText("Deliverable")).toBeInTheDocument();
    // The always-mounted live region announces the outcome.
    expect(screen.getByText("Deliverable: Mailbox exists")).toHaveAttribute("role", "status");
    expect(screen.getByText("Cached")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Score" })).toHaveAttribute("aria-valuenow", "48");
    const stages = screen.getByRole("list", { name: "Sieve stages" });
    expect(
      within(stages)
        .getByText(/Mailbox/)
        .closest("li"),
    ).toHaveAttribute("data-state", "pass");
  });

  it("trims the address and sends fresh=1 when bypassing the cache", async () => {
    const fetchSpy = mockApi({ "/api/check": () => jsonResponse(makeResult()) });
    const user = userEvent.setup();
    await renderCheck();
    await user.click(screen.getByRole("switch", { name: "Bypass cache" }));
    await user.type(input(), "  postmaster@gmail.com  ");
    await user.click(submit());
    await screen.findByText("Mailbox exists");
    const call = fetchSpy.mock.calls.find(([url]) => String(url).startsWith("/api/check"));
    expect(String(call?.[0])).toBe("/api/check?email=postmaster%40gmail.com&fresh=1");
  });

  it("sends the session cookie same-origin and never a bearer token", async () => {
    const fetchSpy = mockApi({ "/api/check": () => jsonResponse(makeResult()) });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "postmaster@gmail.com{Enter}");
    await screen.findByText("Mailbox exists");
    const call = fetchSpy.mock.calls.find(([url]) => String(url).startsWith("/api/check"));
    expect(call?.[1]?.credentials).toBe("same-origin");
    expect(new Headers(call?.[1]?.headers).has("Authorization")).toBe(false);
  });

  it("re-runs the check from a did-you-mean suggestion", async () => {
    const fetchSpy = mockApi({
      "/api/check": (url) =>
        jsonResponse(
          url.searchParams.get("email") === "jane@gmial.com"
            ? makeResult({
                email: "jane@gmial.com",
                verdict: "undeliverable",
                reason: "Domain has no mail servers",
                didYouMean: "jane@gmail.com",
              })
            : makeResult({ email: "jane@gmail.com" }),
        ),
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "jane@gmial.com{Enter}");
    await user.click(await screen.findByRole("button", { name: "jane@gmail.com" }));
    expect(await screen.findByText("Mailbox exists")).toBeInTheDocument();
    expect(input()).toHaveValue("jane@gmail.com");
    expect(
      fetchSpy.mock.calls.filter(([url]) => String(url).startsWith("/api/check")),
    ).toHaveLength(2);
  });

  it.each([
    ["UNSUPPORTED_ADDRESS", 422, "Address not supported", false],
    ["UPSTREAM_TIMEOUT", 504, "Verification timed out", true],
    ["UPSTREAM_ERROR", 502, "Verification service problem", true],
    ["INTERNAL", 500, "Something went wrong", true],
  ] as const)("maps %s to friendly copy", async (code, status, title, retryable) => {
    mockApi({
      "/api/check": () => jsonResponse({ error: { code, message: "internal detail" } }, status),
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "user@example.org{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(title);
    expect(alert).not.toHaveTextContent("internal detail");
    expect(within(alert).queryByRole("button", { name: "Try again" }) !== null).toBe(retryable);
  });

  it("re-reads the session when a signed-in check wasn't saved", async () => {
    let signedIn = true;
    mockApi({
      "/api/auth/session": () => jsonResponse(signedIn ? SIGNED_IN : SIGNED_OUT),
      "/api/check": () => {
        signedIn = false; // e.g. signed out in another tab
        return jsonResponse(makeResult(), 200, { "X-Mailsieve-Saved": "false" });
      },
    });
    const user = userEvent.setup();
    await renderCheck();
    expect(screen.queryByText(/Checks aren.t saved/)).not.toBeInTheDocument();
    await user.type(input(), "postmaster@gmail.com{Enter}");
    expect(await screen.findByText(/Checks aren.t saved/)).toBeInTheDocument();
  });

  it("tells signed-out visitors that checks aren't saved", async () => {
    mockApi({ "/api/auth/session": () => jsonResponse(SIGNED_OUT) });
    await renderCheck();
    expect(await screen.findByText(/Checks aren.t saved/)).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("has no not-saved hint when signed in", async () => {
    mockApi({});
    await renderCheck();
    expect(screen.queryByText(/Checks aren.t saved/)).not.toBeInTheDocument();
  });

  it("points to sign-in on UNAUTHORIZED", async () => {
    mockApi({
      "/api/check": () => jsonResponse({ error: { code: "UNAUTHORIZED", message: "x" } }, 401),
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "user@example.org{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Signed out");
    expect(within(alert).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("reports a network failure", async () => {
    mockApi({
      "/api/check": () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "user@example.org{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach Mailsieve");
  });

  it("counts down Retry-After on RATE_LIMITED and re-enables retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({
      "/api/check": () =>
        jsonResponse({ error: { code: "RATE_LIMITED", message: "slow down" } }, 429, {
          "Retry-After": "3",
        }),
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderCheck();
    await user.type(input(), "user@example.org{Enter}");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Too many checks — try again in 3 s.")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    // Screen readers get one static sentence, not a per-second update.
    expect(within(alert).getByText("Too many checks — try again in 3 seconds.")).toHaveClass(
      "sr-only",
    );
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeDisabled();

    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(alert).toHaveTextContent("try again in 2 s.");
    await act(() => vi.advanceTimersByTimeAsync(2500));
    expect(alert).toHaveTextContent("You can try again now.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("aborts the in-flight check when a new one starts", async () => {
    const signals: AbortSignal[] = [];
    mockApi({
      "/api/check": (url, init) => {
        if (init?.signal) signals.push(init.signal);
        if (url.searchParams.get("email") === "slow@example.org") {
          return new Promise<Response>((_, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            ),
          );
        }
        return jsonResponse(makeResult({ email: "fast@example.org" }));
      },
    });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "slow@example.org{Enter}");
    await user.clear(input());
    await user.type(input(), "fast@example.org{Enter}");
    expect(await screen.findByText("Mailbox exists")).toBeInTheDocument();
    expect(signals[0]?.aborted).toBe(true);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("copies the result as JSON", async () => {
    mockApi({ "/api/check": () => jsonResponse(makeResult()) });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await renderCheck();
    await user.type(input(), "postmaster@gmail.com{Enter}");
    await user.click(await screen.findByRole("button", { name: "Copy JSON" }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(JSON.parse(writeText.mock.calls[0]?.[0] ?? "")).toMatchObject({
      email: "postmaster@gmail.com",
    });
  });

  it("toggles the raw response panel", async () => {
    mockApi({ "/api/check": () => jsonResponse(makeResult()) });
    const user = userEvent.setup();
    await renderCheck();
    await user.type(input(), "postmaster@gmail.com{Enter}");
    const toggle = await screen.findByRole("button", { name: "Raw response" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(screen.getByRole("region", { name: "Raw upstream response" })).toHaveTextContent(
      '"smtp_check": true',
    );
  });
});
