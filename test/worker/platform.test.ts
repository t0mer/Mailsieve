import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import deliverable from "../fixtures/check-deliverable.json";
import notFound from "../fixtures/check-not-found.json";
import homepage from "../fixtures/homepage.html?raw";
import type { ApiErrorBody, CheckResult, HealthResponse } from "../../shared/types";
import { createToken, listTokens, revokeToken } from "../../worker/lib/tokens";
import { HEALTH_PROBE_TTL_MS, resetHealthProbe } from "../../worker/routes/health";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import { call, denyLimiter, json, mockUpstream, uniqueEmail } from "./helpers";

const deny = denyLimiter;
const asUpstream = (email: string, fixture: Record<string, unknown>) =>
  json({ ...fixture, email, user: email.split("@")[0] });

beforeEach(() => {
  resetSecretCache();
  resetHealthProbe();
});
afterEach(() => vi.restoreAllMocks());

describe("result cache", () => {
  it("miss → upstream, then hit with cached:true (case-insensitive key)", async () => {
    const email = uniqueEmail();
    const { calls } = mockUpstream({ check: () => asUpstream(email, deliverable) });

    const first = await (await call(`/api/check?email=${email}`)).json<CheckResult>();
    expect(first.cached).toBe(false);

    const second = await (
      await call(`/api/check?email=${email.toUpperCase()}`)
    ).json<CheckResult>();
    expect(second.cached).toBe(true);
    expect(second.verdict).toBe("deliverable");
    expect(second.email).toBe(email.toUpperCase());
    expect(calls.check).toHaveLength(1);
  });

  it("fresh=1 bypasses the read but still writes", async () => {
    const email = uniqueEmail();
    let fixture: Record<string, unknown> = deliverable;
    const { calls } = mockUpstream({ check: () => asUpstream(email, fixture) });

    await call(`/api/check?email=${email}`);
    fixture = notFound;
    const fresh = await (await call(`/api/check?email=${email}&fresh=1`)).json<CheckResult>();
    expect(fresh.cached).toBe(false);
    expect(fresh.verdict).toBe("undeliverable");

    const after = await (await call(`/api/check?email=${email}`)).json<CheckResult>();
    expect(after).toMatchObject({ cached: true, verdict: "undeliverable" });
    expect(calls.check).toHaveLength(2);
  });

  it("CACHE_TTL_SECONDS=0 disables caching", async () => {
    const email = uniqueEmail();
    const { calls } = mockUpstream({ check: () => asUpstream(email, deliverable) });
    await call(`/api/check?email=${email}`, { CACHE_TTL_SECONDS: "0" });
    const second = await (
      await call(`/api/check?email=${email}`, { CACHE_TTL_SECONDS: "0" })
    ).json<CheckResult>();
    expect(second.cached).toBe(false);
    expect(calls.check).toHaveLength(2);
  });

  it("blank CACHE_TTL_SECONDS falls back to the default (caching on)", async () => {
    const email = uniqueEmail();
    const { calls } = mockUpstream({ check: () => asUpstream(email, deliverable) });
    await call(`/api/check?email=${email}`, { CACHE_TTL_SECONDS: " " });
    const second = await (
      await call(`/api/check?email=${email}`, { CACHE_TTL_SECONDS: " " })
    ).json<CheckResult>();
    expect(second.cached).toBe(true);
    expect(calls.check).toHaveLength(1);
  });

  it("+tag variants share the base address's cache entry", async () => {
    const base = uniqueEmail();
    const [user, domain] = base.split("@");
    const { calls } = mockUpstream({ check: () => asUpstream(base, deliverable) });

    const first = await (await call(`/api/check?email=${user}%2Ba@${domain}`)).json<CheckResult>();
    expect(first).toMatchObject({ cached: false, email: `${user}+a@${domain}`, checkedAs: base });

    const second = await (await call(`/api/check?email=${user}%2Bb@${domain}`)).json<CheckResult>();
    expect(second).toMatchObject({ cached: true, email: `${user}+b@${domain}`, checkedAs: base });

    const plain = await (await call(`/api/check?email=${base}`)).json<CheckResult>();
    expect(plain.cached).toBe(true);
    expect(plain).not.toHaveProperty("checkedAs");
    expect(calls.check).toHaveLength(1);

    const fresh = await (
      await call(`/api/check?email=${user}%2Bc@${domain}&fresh=1`)
    ).json<CheckResult>();
    expect(fresh).toMatchObject({ cached: false, checkedAs: base });
    expect(calls.check).toHaveLength(2);
  });

  it("errors are never cached", async () => {
    const email = uniqueEmail();
    let fail = true;
    const { calls } = mockUpstream({
      check: () =>
        fail
          ? json({ success: false, error: { code: 1, info: "x" } })
          : asUpstream(email, deliverable),
    });
    expect((await call(`/api/check?email=${email}`)).status).toBe(502);
    fail = false;
    const ok = await (await call(`/api/check?email=${email}`)).json<CheckResult>();
    expect(ok.cached).toBe(false);
    expect(calls.check).toHaveLength(3);
  });
});

describe("auth", () => {
  let token = "";
  beforeEach(async () => {
    for (const t of await listTokens(env.HISTORY_DB)) await revokeToken(env.HISTORY_DB, t.id);
    token = (await createToken(env.HISTORY_DB, "platform tests")).token;
  });

  it("the dashboard's own page can check without a token", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const res = await call(`/api/check?email=${email}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Mailsieve-Saved")).toBe("false");
  });

  it.each([[undefined], ["cross-site"], ["same-site"], ["none"], ["SAME-ORIGIN"]])(
    "401 without a token when Sec-Fetch-Site is %s",
    async (site) => {
      const { calls } = mockUpstream({ check: () => json(deliverable) });
      const headers: Record<string, string> = site ? { "Sec-Fetch-Site": site } : {};
      for (const init of [
        { headers },
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ email: "a@b.co" }),
        },
      ]) {
        const path = init.method ? "/api/check" : "/api/check?email=a@b.co";
        const res = await call(path, {}, init, { browser: false });
        expect(res.status).toBe(401);
        const body = await res.json<ApiErrorBody>();
        expect(body.error).toEqual({ code: "UNAUTHORIZED", message: "An API token is required" });
        expect(res.headers.get("WWW-Authenticate")).toMatch(/^Bearer/);
      }
      expect(calls.check).toHaveLength(0);
    },
  );

  it("a cross-origin page allowed by ALLOWED_ORIGINS still needs a token", async () => {
    const { calls } = mockUpstream({ check: () => json(deliverable) });
    const res = await call(
      "/api/check?email=a@b.co",
      { ALLOWED_ORIGINS: "https://app.example" },
      { headers: { Origin: "https://app.example", "Sec-Fetch-Site": "cross-site" } },
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
    expect(calls.check).toHaveLength(0);
  });

  it("an API client with a token needs no browser headers", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const headers = { Authorization: `Bearer ${token}` };
    const res = await call(`/api/check?email=${email}`, {}, { headers }, { browser: false });
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Mailsieve-Saved")).toBe("true");
  });

  it.each(["Bearer wrong", "Basic dGVzdA==", "Bearer ms_made-up-token", "TOKEN+x"])(
    "401 with Authorization %s",
    async (authorization) => {
      const { calls } = mockUpstream({ check: () => json(deliverable) });
      const headers = { Authorization: authorization.replace("TOKEN", `Bearer ${token}`) };
      const res = await call("/api/check?email=a@b.co", {}, { headers });
      expect(res.status).toBe(401);
      expect((await res.json<ApiErrorBody>()).error.code).toBe("UNAUTHORIZED");
      expect(res.headers.get("WWW-Authenticate")).toMatch(/^Bearer/);
      expect(calls.check).toHaveLength(0);
    },
  );

  it("200 with a generated token, and records when it was used", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const headers = { Authorization: `Bearer ${token}` };
    expect((await call(`/api/check?email=${email}`, {}, { headers })).status).toBe(200);
    const [info] = await listTokens(env.HISTORY_DB);
    expect(info?.lastUsedAt).not.toBeNull();
  });

  it("401 once the token is revoked", async () => {
    const { calls } = mockUpstream({ check: () => json(deliverable) });
    const [info] = await listTokens(env.HISTORY_DB);
    await revokeToken(env.HISTORY_DB, info?.id ?? "");
    const headers = { Authorization: `Bearer ${token}` };
    expect((await call("/api/check?email=a@b.co", {}, { headers })).status).toBe(401);
    expect(calls.check).toHaveLength(0);
  });

  it("health and openapi stay public", async () => {
    mockUpstream({ check: () => json({}) });
    expect((await call("/api/health")).status).toBe(200);
    expect((await call("/api/openapi.json")).status).toBe(200);
  });
});

describe("rate limiting", () => {
  it("429 RATE_LIMITED with Retry-After, keyed by CF-Connecting-IP", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const res = await call(
      "/api/check?email=a@b.co",
      { RATE_LIMITER: { limit } },
      { headers: { "CF-Connecting-IP": "203.0.113.7" } },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await res.json<ApiErrorBody>()).error.code).toBe("RATE_LIMITED");
    expect(limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
  });

  it("keys IPv6 clients by /64 and IPv4 by address", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    for (const ip of ["2001:db8:1:2:aaaa::1", "2001:0db8:0001:0002:ffff:ffff:ffff:fffe"]) {
      await call(
        "/api/check?email=bad",
        { RATE_LIMITER: { limit } },
        { headers: { "CF-Connecting-IP": ip } },
      );
    }
    expect(limit.mock.calls.map((c) => (c as unknown as [{ key: string }])[0].key)).toEqual([
      "2001:db8:1:2::/64",
      "2001:db8:1:2::/64",
    ]);
  });

  it("is applied before auth so token guessing is throttled", async () => {
    const res = await call(
      "/api/check?email=a@b.co",
      { RATE_LIMITER: deny },
      { headers: { Authorization: "Bearer wrong" } },
    );
    expect(res.status).toBe(429);
  });
});

describe("headers and CORS", () => {
  it("API responses (success and error) carry security headers", async () => {
    mockUpstream({ check: () => json({}) });
    for (const path of ["/api/health", "/api/nope", "/api/check"]) {
      const res = await call(path);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("Permissions-Policy")).toContain("camera=()");
    }
  });

  it("OPTIONS without CORS → 204 with Allow", async () => {
    const res = await call("/api/check", {}, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("GET, POST, OPTIONS");
  });

  it("no CORS headers by default", async () => {
    const res = await call("/api/health", {}, { headers: { Origin: "https://evil.example" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("allows listed origins, including preflight", async () => {
    const vars = { ALLOWED_ORIGINS: "https://app.example, https://other.example/" };
    const pre = await call("/api/check", vars, {
      method: "OPTIONS",
      headers: {
        Origin: "https://other.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBe("https://other.example");
    expect(pre.headers.get("Access-Control-Allow-Headers")).toMatch(/Authorization/i);

    const denied = await call("/api/health", vars, { headers: { Origin: "https://evil.example" } });
    expect(denied.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("/api/health", () => {
  it("reports status, version and reachable upstream", async () => {
    mockUpstream({ check: () => json({}) });
    const body = await (await call("/api/health")).json<HealthResponse>();
    expect(body).toMatchObject({ status: "ok", upstream: "reachable" });
    expect(body.version).toMatch(/^\d{4}\.\d{1,2}\.\d+$/);
  });

  it("caches the probe for 60 s, then probes again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let up = true;
      const { calls } = mockUpstream({
        homepage: () => (up ? new Response(homepage) : new Response("down", { status: 503 })),
        check: () => json({}),
      });
      expect((await (await call("/api/health")).json<HealthResponse>()).upstream).toBe("reachable");

      // Upstream goes down; within 60 s the cached probe still answers.
      up = false;
      resetSecretCache();
      vi.advanceTimersByTime(HEALTH_PROBE_TTL_MS - 1_000);
      expect((await (await call("/api/health")).json<HealthResponse>()).upstream).toBe("reachable");
      expect(calls.homepage).toBe(1);

      vi.advanceTimersByTime(2_000);
      expect((await (await call("/api/health")).json<HealthResponse>()).upstream).toBe(
        "unreachable",
      );
      expect(calls.homepage).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports unreachable when the secret can't be obtained", async () => {
    mockUpstream({ homepage: () => new Response("down", { status: 503 }), check: () => json({}) });
    const body = await (await call("/api/health")).json<HealthResponse>();
    expect(body.upstream).toBe("unreachable");
  });
});

describe("/api/openapi.json", () => {
  it("is an OpenAPI 3.1 document covering every endpoint", async () => {
    const doc = await (
      await call("/api/openapi.json")
    ).json<{
      openapi: string;
      paths: Record<string, unknown>;
    }>();
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths).sort()).toEqual(
      [
        "/api/check",
        "/api/health",
        "/api/openapi.json",
        "/api/auth/session",
        "/api/auth/login",
        "/api/tokens",
        "/api/tokens/{id}",
        "/api/auth/logout",
        "/api/history",
        "/api/history/{id}",
      ].sort(),
    );
  });
});
