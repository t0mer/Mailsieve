import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { buildCurl, parseSpec, shellQuote } from "@/lib/openapi";
import { settingsStore } from "@/lib/settings";
import { openApiDocument } from "../../worker/openapi";
import { renderRoute, jsonResponse, mockApi } from "./fixtures";

function renderApi() {
  return renderRoute("/api");
}

const region = (name: string | RegExp) => screen.getByRole("region", { name });

beforeEach(() => settingsStore.reload());

describe("API view", () => {
  it("shows a loading state, then every endpoint from the live document", async () => {
    let release: () => void = () => {};
    mockApi({
      "/api/openapi.json": () =>
        new Promise<Response>((r) => (release = () => r(jsonResponse(openApiDocument)))),
    });
    await renderApi();
    expect(screen.getByText("Loading the API description…")).toBeInTheDocument();
    release();
    expect(await screen.findByRole("heading", { name: "Mailsieve API" })).toBeInTheDocument();
    for (const path of [
      "/api/check",
      "/api/health",
      "/api/openapi.json",
      "/api/history",
      "/api/history/{id}",
    ]) {
      expect(screen.getAllByText(path, { selector: "code" }).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText("GET").length).toBe(4);
    expect(screen.getAllByText("POST").length).toBe(1);
    expect(screen.getAllByText("DELETE").length).toBe(2);
    // Checks need a token now; only health and openapi are public.
    expect(screen.queryByText("Optional bearer token")).not.toBeInTheDocument();
    expect(screen.getAllByText("Bearer token required")).toHaveLength(5);
    // Browser-only sign-in and token-management endpoints are not listed.
    expect(screen.queryByText("/api/auth/login", { selector: "code" })).not.toBeInTheDocument();
    expect(screen.queryByText("/api/tokens", { selector: "code" })).not.toBeInTheDocument();
  });

  it("builds curl snippets for the current origin", async () => {
    mockApi({ "/api/openapi.json": () => jsonResponse(openApiDocument) });
    await renderApi();
    await screen.findByRole("heading", { name: "Mailsieve API" });
    expect(region("curl for GET /api/check")).toHaveTextContent(
      `'${window.location.origin}/api/check?email=postmaster%40gmail.com'`,
    );
    const post = region("curl for POST /api/check").textContent ?? "";
    expect(post).toContain("-X POST");
    expect(post).toContain(`-d '{"email":"postmaster@gmail.com","fresh":false}'`);
    expect(post).toContain("Authorization: Bearer $MAILSIEVE_TOKEN");
  });

  it("adds the bearer header via an env var", async () => {
    mockApi({ "/api/openapi.json": () => jsonResponse(openApiDocument) });
    await renderApi();
    await screen.findByRole("heading", { name: "Mailsieve API" });
    expect(region("curl for GET /api/check")).toHaveTextContent(
      "Authorization: Bearer $MAILSIEVE_TOKEN",
    );
    expect(region("curl for GET /api/health")).not.toHaveTextContent("Authorization");
    expect(screen.getByRole("link", { name: "Settings → API tokens" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.queryByText("API_TOKEN")).not.toBeInTheDocument();
  });

  it("shows example request and response bodies", async () => {
    mockApi({ "/api/openapi.json": () => jsonResponse(openApiDocument) });
    await renderApi();
    await screen.findByRole("heading", { name: "Mailsieve API" });
    expect(region("POST /api/check request body")).toHaveTextContent('"fresh": false');
    expect(region("GET /api/check example response")).toHaveTextContent('"verdict": "deliverable"');
  });

  it("shows an error state with retry", async () => {
    let fail = true;
    mockApi({
      "/api/openapi.json": () =>
        fail
          ? jsonResponse({ error: { code: "INTERNAL", message: "x" } }, 500)
          : jsonResponse(openApiDocument),
    });
    const user = userEvent.setup();
    await renderApi();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the API description");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Mailsieve API" })).toBeInTheDocument();
  });

  it("treats a non-OpenAPI response as an error", async () => {
    mockApi({ "/api/openapi.json": () => jsonResponse({ hello: "world" }) });
    await renderApi();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the API description");
  });
});

describe("openapi helpers", () => {
  it("shell-quotes single quotes safely", async () => {
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote("$(rm -rf /)")).toBe("'$(rm -rf /)'");
  });

  it("parses operations, parameters and bearer security", async () => {
    const spec = parseSpec(openApiDocument);
    const get = spec.operations.find((op) => op.method === "GET" && op.path === "/api/check");
    expect(get?.bearer).toBe(true);
    expect(get?.parameters.map((p) => [p.name, p.required])).toEqual([
      ["email", true],
      ["fresh", false],
    ]);
    const health = spec.operations.find((op) => op.path === "/api/health");
    expect(health?.bearer).toBe(false);
    expect(health && buildCurl(health, "https://x.test", true)).toBe(
      "curl -sS 'https://x.test/api/health'",
    );
  });

  it("fills path parameters in curl snippets", () => {
    const spec = parseSpec(openApiDocument);
    const del = spec.operations.find((op) => op.path === "/api/history/{id}");
    expect(del && buildCurl(del, "https://x.test", true)).toBe(
      [
        "curl -sS \\",
        "  -X DELETE \\",
        `  -H "Authorization: Bearer $MAILSIEVE_TOKEN" \\`,
        "  'https://x.test/api/history/6f1c0a52-3d0e-4a8e-9a57-1c2b9d6f0e11'",
      ].join("\n"),
    );
  });
});
