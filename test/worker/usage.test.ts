import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import { clearHistory } from "../../worker/lib/history";
import { createSession, SESSION_COOKIE } from "../../worker/lib/session";
import { createToken } from "../../worker/lib/tokens";
import { resetPruneClock, USAGE_RETENTION_MS } from "../../worker/lib/usage";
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
