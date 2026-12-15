import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import disposable from "../fixtures/check-disposable.json";
import homepageNoSecret from "../fixtures/homepage-no-secret.html?raw";
import invalidFormat from "../fixtures/check-invalid-format.json";
import noMx from "../fixtures/check-no-mx.json";
import notFound from "../fixtures/check-not-found.json";
import plus from "../fixtures/check-plus.json";
import smtpBlocked from "../fixtures/check-unknown-smtp-blocked.json";
import type { ApiErrorBody, CheckResult } from "../../shared/types";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import { call, json, mockUpstream } from "./helpers";

// Cache off so every test exercises the upstream path; caching is covered in platform.test.ts.
const NO_CACHE = { CACHE_TTL_SECONDS: "0" };
const get = (path: string) => call(path, NO_CACHE);
const post = (body: unknown) =>
  call("/api/check", NO_CACHE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => resetSecretCache());
afterEach(() => vi.restoreAllMocks());

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
  const body = await res.json<ApiErrorBody>();
  expect(body.error.code).toBe(code);
  expect(body.error.message).toBeTypeOf("string");
  return body;
}

describe("/api/check verdicts from real upstream fixtures", () => {
  it.each([
    ["postmaster@gmail.com", deliverable, "deliverable"],
    ["zq8x7k2m4v9@gmail.com", notFound, "undeliverable"],
    ["someone@zq8x7k2m4v9-nomx-test.com", noMx, "undeliverable"],
    ["test@mailinator.com", disposable, "risky"],
    ["postmaster@outlook.com", smtpBlocked, "unknown"],
  ])("%s → %s", async (email, fixture, verdict) => {
    mockUpstream({ check: () => json(fixture) });
    const res = await get(`/api/check?email=${encodeURIComponent(email)}`);
    expect(res.status).toBe(200);
    const body = await res.json<CheckResult>();
    expect(body.verdict).toBe(verdict);
    expect(body.email).toBe(email);
    expect(body.cached).toBe(false);
    expect(body.raw).toEqual(fixture);
  });

  it("normalizes fields", async () => {
    mockUpstream({ check: () => json(deliverable) });
    const body = await (await get("/api/check?email=postmaster@gmail.com")).json<CheckResult>();
    expect(body.didYouMean).toBeNull();
    expect(body.score).toBe(deliverable.score);
    expect(body.checks).toMatchObject({ formatValid: true, mxFound: true, role: true });
    expect(() => new Date(body.checkedAt).toISOString()).not.toThrow();
  });

  it("POST returns the same result", async () => {
    mockUpstream({ check: () => json(deliverable) });
    const res = await post({ email: "postmaster@gmail.com" });
    expect(res.status).toBe(200);
    expect((await res.json<CheckResult>()).verdict).toBe("deliverable");
  });
});

describe("/api/check +tag addresses", () => {
  it("checks the base address and reports it as checkedAs", async () => {
    const { calls } = mockUpstream({ check: () => json(deliverable) });
    const res = await get(`/api/check?email=${encodeURIComponent("Postmaster+news@gmail.com")}`);
    expect(res.status).toBe(200);
    const body = await res.json<CheckResult>();
    expect(calls.check[0]?.searchParams.get("email_address")).toBe("Postmaster@gmail.com");
    expect(body.email).toBe("Postmaster+news@gmail.com");
    expect(body.checkedAs).toBe("Postmaster@gmail.com");
    expect(body.verdict).toBe("deliverable");
  });

  it("leaves a leading + alone (still 422 when upstream mangles it)", async () => {
    const { calls } = mockUpstream({ check: () => json(plus) });
    const res = await get(`/api/check?email=${encodeURIComponent("+tag@gmail.com")}`);
    await expectError(res, 422, "UNSUPPORTED_ADDRESS");
    expect(calls.check[0]?.searchParams.get("email_address")).toBe("+tag@gmail.com");
  });

  it("omits checkedAs when nothing was stripped", async () => {
    mockUpstream({ check: () => json(deliverable) });
    const body = await (await get("/api/check?email=postmaster@gmail.com")).json<CheckResult>();
    expect(body).not.toHaveProperty("checkedAs");
  });
});

describe("/api/check errors", () => {
  it.each(["", "?email=", "?email=not-an-email", `?email=${"a".repeat(250)}@b.com`])(
    "400 INVALID_EMAIL for %s",
    async (qs) => {
      const { calls } = mockUpstream({ check: () => json(deliverable) });
      await expectError(await get(`/api/check${qs}`), 400, "INVALID_EMAIL");
      expect(calls.check).toHaveLength(0);
    },
  );

  it("400 for a non-JSON POST body", async () => {
    await expectError(await post("{nope"), 400, "INVALID_EMAIL");
  });

  it("422 UNSUPPORTED_ADDRESS when upstream echoes a different address", async () => {
    mockUpstream({ check: () => json(plus) });
    await expectError(
      await get("/api/check?email=zq8x7k2m4v9@gmail.com"),
      422,
      "UNSUPPORTED_ADDRESS",
    );
  });

  it("400 INVALID_EMAIL when upstream reports a format error", async () => {
    mockUpstream({ check: () => json(invalidFormat) });
    await expectError(await get("/api/check?email=a@b.co"), 400, "INVALID_EMAIL");
  });

  it("502 UPSTREAM_SECRET when the homepage has no secret", async () => {
    mockUpstream({ homepage: () => new Response(homepageNoSecret), check: () => json({}) });
    await expectError(await get("/api/check?email=a@b.co"), 502, "UPSTREAM_SECRET");
  });

  it("502 UPSTREAM_ERROR with upstream info after the retry fails", async () => {
    mockUpstream({ check: () => json({ success: false, error: { code: 1, info: "boom" } }) });
    const body = await expectError(await get("/api/check?email=a@b.co"), 502, "UPSTREAM_ERROR");
    expect(body.error.message).toContain("boom");
  });

  it("504 UPSTREAM_TIMEOUT", async () => {
    mockUpstream({
      check: () => {
        throw new DOMException("timed out", "TimeoutError");
      },
    });
    await expectError(await get("/api/check?email=a@b.co"), 504, "UPSTREAM_TIMEOUT");
  });

  it("network failure → 502 UPSTREAM_ERROR without leaking details", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new TypeError("secret internal detail");
    });
    const body = await expectError(await get("/api/check?email=a@b.co"), 502, "UPSTREAM_ERROR");
    expect(body.error.message).not.toContain("secret internal detail");
  });
});

describe("routing", () => {
  it("unknown /api/* → 404 JSON", async () => {
    await expectError(await get("/api/nope"), 404, "NOT_FOUND");
  });

  it("non-API unknown path → SPA index.html", async () => {
    const res = await get("/history/some/deep/link");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/text\/html/);
    expect(await res.text()).toContain('<div id="root">');
  });
});
