import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import type { UsageReport } from "../../shared/types";
import { clearHistory } from "../../worker/lib/history";
import { createSession, SESSION_COOKIE } from "../../worker/lib/session";
import { createToken, revokeToken } from "../../worker/lib/tokens";
import { queryUsage, resetPruneClock, USAGE_RETENTION_MS } from "../../worker/lib/usage";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import {
  call,
  denyLimiter,
  json,
  mockUpstream,
  resetTokens,
  unauthorized,
  uniqueEmail,
} from "./helpers";

const ADMIN = {
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "pw-for-tests",
  SESSION_SECRET: "secret-for-tests",
  CACHE_TTL_SECONDS: "0",
};
const db = env.HISTORY_DB;

interface UsageRow {
  token_id: string;
  ts: number;
  endpoint: string;
  outcome: string;
  verdict: string | null;
  cached: number | null;
}

let token = "";
let tokenId = "";
let cookie = "";
beforeEach(async () => {
  await resetTokens(db);
  await db.prepare("DELETE FROM api_usage").run();
  await clearHistory(db);
  const created = await createToken(db, "usage tests");
  token = created.token;
  tokenId = created.entry.id;
  resetSecretCache();
  resetPruneClock();
  cookie = `${SESSION_COOKIE}=${await createSession(
    {
      username: ADMIN.ADMIN_USERNAME,
      password: ADMIN.ADMIN_PASSWORD,
      secret: ADMIN.SESSION_SECRET,
    },
    60,
  )}`;
});
afterEach(() => vi.restoreAllMocks());

const rows = async () =>
  (await db.prepare("SELECT * FROM api_usage ORDER BY ts").all<UsageRow>()).results;

const upstreamOk = () =>
  mockUpstream({
    check: (url) => {
      const email = url.searchParams.get("email_address") ?? "";
      return json({ ...deliverable, email, user: email.split("@")[0] });
    },
  });

const apiCheck = (email: string, overrides = {}) =>
  call(
    `/api/check?email=${encodeURIComponent(email)}`,
    { ...ADMIN, ...overrides },
    { headers: { Authorization: `Bearer ${token}` } },
    { browser: false },
  );

describe("recording token usage", () => {
  it("records a token check with verdict and cache flag", async () => {
    upstreamOk();
    const res = await apiCheck(uniqueEmail());
    expect(res.status).toBe(200);
    const [row, ...rest] = await rows();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      token_id: tokenId,
      endpoint: "check",
      outcome: "ok",
      verdict: "deliverable",
      cached: 0,
    });
    expect(Math.abs((row?.ts ?? 0) - Date.now())).toBeLessThan(60_000);
  });

  it("records the error code of a failed token check", async () => {
    const bad = await apiCheck("not-an-email");
    expect(bad.status).toBe(400);
    mockUpstream({ check: () => unauthorized() });
    const failed = await apiCheck(uniqueEmail());
    expect(failed.status).toBe(502);
    expect((await rows()).map((r) => [r.outcome, r.verdict, r.cached])).toEqual([
      ["INVALID_EMAIL", null, null],
      ["UPSTREAM_ERROR", null, null],
    ]);
  });

  it("records token history calls", async () => {
    const res = await call(
      "/api/history",
      ADMIN,
      { headers: { Authorization: `Bearer ${token}` } },
      { browser: false },
    );
    expect(res.status).toBe(200);
    expect(await rows()).toMatchObject([{ token_id: tokenId, endpoint: "history", outcome: "ok" }]);
  });

  it("does not record session, page or rejected calls", async () => {
    upstreamOk();
    expect(
      (await call(`/api/check?email=${uniqueEmail()}`, ADMIN, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(200);
    expect((await call(`/api/check?email=${uniqueEmail()}`, ADMIN)).status).toBe(200);
    const wrong = await call(
      `/api/check?email=${uniqueEmail()}`,
      ADMIN,
      { headers: { Authorization: "Bearer ms_not-a-real-token" } },
      { browser: false },
    );
    expect(wrong.status).toBe(401);
    const limited = await apiCheck(uniqueEmail(), { RATE_LIMITER: denyLimiter });
    expect(limited.status).toBe(429);
    expect(await rows()).toEqual([]);
  });

  it("a failing usage write doesn't change the response", async () => {
    upstreamOk();
    const broken = new Proxy(db, {
      get(target, prop) {
        if (prop === "prepare") {
          return (sql: string) => {
            if (sql.includes("INSERT INTO api_usage")) throw new Error("D1 daily limit reached");
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    const res = await apiCheck(uniqueEmail(), { HISTORY_DB: broken });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ verdict: "deliverable" });
    expect(await rows()).toEqual([]);
  });

  it("prunes rows older than 90 days at most once an hour", async () => {
    upstreamOk();
    const old = Date.now() - USAGE_RETENTION_MS - 60_000;
    const insertOld = (id: string) =>
      db
        .prepare(
          "INSERT INTO api_usage (id, token_id, ts, endpoint, outcome) VALUES (?, ?, ?, 'check', 'ok')",
        )
        .bind(id, tokenId, old)
        .run();
    await insertOld("old-1");
    await apiCheck(uniqueEmail());
    expect((await rows()).map((r) => r.ts > old)).toEqual([true]);

    await insertOld("old-2");
    await apiCheck(uniqueEmail());
    expect((await rows()).filter((r) => r.ts === old)).toHaveLength(1);
  });
});

describe("GET /api/usage", () => {
  const H = Date.UTC(2026, 11, 14, 10);
  const MIN = 60_000;
  const HOUR = 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  let a = "";
  let b = "";
  let c = "";
  let d = "";

  const seed = (
    id: string,
    tokenIdArg: string,
    ts: number,
    endpoint: string,
    outcome: string,
    verdict: string | null = null,
    cached: number | null = null,
  ) =>
    db
      .prepare(
        "INSERT INTO api_usage (id, token_id, ts, endpoint, outcome, verdict, cached) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(id, tokenIdArg, ts, endpoint, outcome, verdict, cached)
      .run();

  beforeEach(async () => {
    await resetTokens(db);
    a = (await createToken(db, "CRM sync")).entry.id;
    b = (await createToken(db, "Old import")).entry.id;
    c = (await createToken(db, "Ancient")).entry.id;
    d = (await createToken(db, "Unused")).entry.id;
    await revokeToken(db, b);
    await revokeToken(db, c);
    await seed("u1", a, H + 5 * MIN, "check", "ok", "deliverable", 0);
    await seed("u2", a, H + 10 * MIN, "check", "ok", "deliverable", 1);
    await seed("u3", a, H + 70 * MIN, "check", "INVALID_EMAIL");
    await seed("u4", b, H + 20 * MIN, "check", "ok", "undeliverable", 0);
    await seed("u5", a, H + 30 * MIN, "history", "ok");
    await seed("u6", c, H - 10 * 24 * HOUR, "check", "ok", "deliverable", 0);
  });

  const report = (query: string, headers: Record<string, string> = { Cookie: cookie }) =>
    call(`/api/usage?${query}`, ADMIN, { headers });
  const range = `from=${iso(H - HOUR)}&to=${iso(H + 3 * HOUR)}`;

  it("returns hourly buckets and outcome counts per token", async () => {
    const res = await report(range);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json<UsageReport>();
    expect(body.from).toBe(iso(H - HOUR));
    expect(body.to).toBe(iso(H + 3 * HOUR));
    expect(body.buckets).toHaveLength(4);
    expect(body.buckets).toEqual(
      expect.arrayContaining([
        { hour: iso(H), tokenId: a, endpoint: "check", calls: 2, ok: 2, errors: 0, cached: 1 },
        { hour: iso(H), tokenId: a, endpoint: "history", calls: 1, ok: 1, errors: 0, cached: 0 },
        { hour: iso(H), tokenId: b, endpoint: "check", calls: 1, ok: 1, errors: 0, cached: 0 },
        {
          hour: iso(H + HOUR),
          tokenId: a,
          endpoint: "check",
          calls: 1,
          ok: 0,
          errors: 1,
          cached: 0,
        },
      ]),
    );
    expect(body.outcomes).toHaveLength(4);
    expect(body.outcomes).toEqual(
      expect.arrayContaining([
        { tokenId: a, endpoint: "check", outcome: "ok", calls: 2 },
        { tokenId: a, endpoint: "check", outcome: "INVALID_EMAIL", calls: 1 },
        { tokenId: a, endpoint: "history", outcome: "ok", calls: 1 },
        { tokenId: b, endpoint: "check", outcome: "ok", calls: 1 },
      ]),
    );
  });

  it("lists active tokens and revoked tokens with usage in range", async () => {
    const body = await (await report(range)).json<UsageReport>();
    expect(body.tokens.map((t) => [t.name, t.revoked])).toEqual([
      ["CRM sync", false],
      ["Old import", true],
      ["Unused", false],
    ]);
    expect(body.tokens[0]).toEqual({
      id: a,
      name: "CRM sync",
      prefix: expect.stringMatching(/^ms_/),
      revoked: false,
      createdAt: expect.any(String),
      lastUsedAt: null,
    });
    expect(body.tokens.map((t) => t.id)).not.toContain(c);
    expect(body.tokens.map((t) => t.id)).toContain(d);
    expect(JSON.stringify(body)).not.toMatch(/token_hash|[0-9a-f]{64}/);
  });

  it("reads the usage rows in a single query", async () => {
    const sql: string[] = [];
    const spy = new Proxy(db, {
      get(target, prop) {
        if (prop === "prepare") {
          return (q: string) => {
            sql.push(q);
            return target.prepare(q);
          };
        }
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    await queryUsage(spy, { from: H - HOUR, to: H + 3 * HOUR, tokenIds: null });
    const scans = sql.flatMap((q) => q.match(/FROM api_usage/g) ?? []);
    expect(scans).toHaveLength(1);
  });

  it("filters buckets and outcomes by token but keeps the token list", async () => {
    const body = await (await report(`${range}&tokens=${b}`)).json<UsageReport>();
    expect(body.buckets.map((x) => x.tokenId)).toEqual([b]);
    expect(body.outcomes.map((x) => x.tokenId)).toEqual([b]);
    expect(body.tokens).toHaveLength(3);
  });

  it.each([
    ["no dates", ""],
    ["a malformed date", `from=yesterday&to=${iso(H)}`],
    ["from after to", `from=${iso(H)}&to=${iso(H - HOUR)}`],
    ["from equal to", `from=${iso(H)}&to=${iso(H)}`],
    ["a range over 90 days", `from=${iso(H - 92 * 24 * HOUR)}&to=${iso(H)}`],
    ["a malformed token id", `${range}&tokens=not-an-id`],
    [
      "too many token ids",
      `${range}&tokens=${Array(51).fill("0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10").join(",")}`,
    ],
  ])("rejects %s", async (_label, query) => {
    const res = await report(query);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });

  it("needs the admin session", async () => {
    expect((await report(range, {})).status).toBe(401);
    const withToken = await call(
      `/api/usage?${range}`,
      ADMIN,
      { headers: { Authorization: `Bearer ${(await createToken(db, "x")).token}` } },
      { browser: false },
    );
    expect(withToken.status).toBe(401);
  });

  it("is rate limited in its own bucket", async () => {
    const keys: string[] = [];
    const limiter: RateLimit = {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: true };
      },
    };
    await call(
      `/api/usage?${range}`,
      { ...ADMIN, RATE_LIMITER: limiter },
      { headers: { Cookie: cookie, "CF-Connecting-IP": "203.0.113.7" } },
    );
    expect(keys).toEqual(["usage:203.0.113.7"]);
  });
});
