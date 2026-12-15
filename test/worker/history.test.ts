import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import notFound from "../fixtures/check-not-found.json";
import type { ApiErrorBody, CheckResult, HistoryEntry } from "../../shared/types";
import { clearHistory, listHistory, saveCheck } from "../../worker/lib/history";
import { createSession, SESSION_COOKIE } from "../../worker/lib/session";
import { createToken, listTokens, revokeToken } from "../../worker/lib/tokens";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import { call, denyLimiter, json, mockUpstream, uniqueEmail } from "./helpers";

const ADMIN = {
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "pw-for-tests",
  SESSION_SECRET: "secret-for-tests",
  CACHE_TTL_SECONDS: "0",
};
const ORIGIN = "https://mailsieve.test";
const db = env.HISTORY_DB;

let cookie = "";
let apiToken = "";
beforeEach(async () => {
  for (const t of await listTokens(db)) await revokeToken(db, t.id);
  apiToken = (await createToken(db, "history tests")).token;
  resetSecretCache();
  await clearHistory(db);
  const token = await createSession(
    {
      username: ADMIN.ADMIN_USERNAME,
      password: ADMIN.ADMIN_PASSWORD,
      secret: ADMIN.SESSION_SECRET,
    },
    60,
  );
  cookie = `${SESSION_COOKIE}=${token}`;
});
afterEach(() => vi.restoreAllMocks());

const asUpstream = (email: string, fixture: Record<string, unknown>) =>
  json({ ...fixture, email, user: email.split("@")[0] });

const check = (email: string, headers: Record<string, string> = {}) =>
  call(`/api/check?email=${encodeURIComponent(email)}`, ADMIN, { headers });

const list = async (headers: Record<string, string> = { Cookie: cookie }) =>
  (await (await call("/api/history", ADMIN, { headers })).json<{ entries: HistoryEntry[] }>())
    .entries;

describe("saving checks", () => {
  it("saves a signed-in check as web and a token check as api", async () => {
    const a = uniqueEmail();
    const b = uniqueEmail();
    mockUpstream({
      check: (url) => asUpstream(url.searchParams.get("email_address") ?? "", deliverable),
    });
    const web = await check(a, { Cookie: cookie });
    expect(web.status).toBe(200);
    expect(web.headers.get("X-Mailsieve-Saved")).toBe("true");
    const api = await check(b, { Authorization: `Bearer ${apiToken}` });
    expect(api.headers.get("X-Mailsieve-Saved")).toBe("true");

    const entries = await list();
    expect(entries.map((e) => [e.email, e.source])).toEqual([
      [b, "api"],
      [a, "web"],
    ]);
    expect(entries[0]).toMatchObject({ verdict: "deliverable", cached: false });
    expect(entries[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a signed-in session needs no Sec-Fetch-Site header", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const res = await call(
      `/api/check?email=${email}`,
      ADMIN,
      { headers: { Cookie: cookie } },
      { browser: false },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Mailsieve-Saved")).toBe("true");
  });

  it("does not save anonymous checks", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const res = await check(email);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Mailsieve-Saved")).toBe("false");
    expect(await list()).toEqual([]);
  });

  it("treats an expired or forged session cookie as anonymous, and says so", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    for (const bad of [`${cookie}x`, `${SESSION_COOKIE}=not.a-token`]) {
      const res = await check(email, { Cookie: bad });
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Mailsieve-Saved")).toBe("false");
    }
    expect(await list()).toEqual([]);
  });

  it("an empty bearer header (unset shell variable) counts as no token", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const res = await check(email, { Authorization: "Bearer " });
    expect(res.status).toBe(200);
    expect(await list()).toEqual([]);
  });

  it("does not save failed checks", async () => {
    mockUpstream({ check: () => json({ success: false, error: { code: 999, type: "x" } }) });
    expect((await check(uniqueEmail(), { Cookie: cookie })).status).toBe(502);
    expect(await list()).toEqual([]);
  });

  it("saves the address as sent, with checkedAs for a +tag", async () => {
    const base = uniqueEmail();
    const [user, domain] = base.split("@");
    mockUpstream({ check: () => asUpstream(base, notFound) });
    await check(`${user}+news@${domain}`, { Cookie: cookie });
    expect((await list())[0]).toMatchObject({ email: `${user}+news@${domain}`, checkedAs: base });
  });

  it("a failed save never fails the check", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    const broken = {
      prepare: () => {
        throw new Error("D1 down");
      },
      batch: () => Promise.reject(new Error("D1 down")),
    } as unknown as D1Database;
    const res = await call(
      `/api/check?email=${email}`,
      { ...ADMIN, HISTORY_DB: broken },
      {
        headers: { Cookie: cookie },
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Mailsieve-Saved")).toBe("false");
  });

  it("a cache hit is saved too", async () => {
    const email = uniqueEmail();
    const { calls } = mockUpstream({ check: () => asUpstream(email, deliverable) });
    const cached = { ...ADMIN, CACHE_TTL_SECONDS: "60" };
    await call(`/api/check?email=${email}`, cached, { headers: { Cookie: cookie } });
    const second = await call(`/api/check?email=${email}`, cached, { headers: { Cookie: cookie } });
    expect((await second.json<CheckResult>()).cached).toBe(true);
    expect(calls.check).toHaveLength(1);
    const entries = await list();
    expect(entries).toHaveLength(2);
    // The cached entry keeps the original check time and says it came from the cache.
    expect(entries[0]).toMatchObject({ cached: true, checkedAt: entries[1]?.checkedAt });
    expect(entries[1]?.cached).toBe(false);
  });
});

describe("storage", () => {
  it("keeps only the newest entries", async () => {
    const result = (email: string) =>
      ({
        email,
        verdict: "unknown",
        reason: "",
        checks: {},
        cached: false,
        checkedAt: "2026-12-15T09:00:00.000Z",
      }) as unknown as CheckResult;
    for (const n of [1, 2, 3, 4, 5]) await saveCheck(db, result(`u${n}@x.co`), "web", 3);
    const entries = await listHistory(db);
    expect(entries.map((e) => e.email)).toEqual(["u5@x.co", "u4@x.co", "u3@x.co"]);
    expect(entries.every((e) => e.checkedAt === "2026-12-15T09:00:00.000Z")).toBe(true);
  });
});

describe("/api/history", () => {
  it.each([[{}], [{ Cookie: `${SESSION_COOKIE}=forged.sig` }]])(
    "401 for anonymous callers %j",
    async (headers) => {
      const res = await call("/api/history", ADMIN, { headers });
      expect(res.status).toBe(401);
      expect((await res.json<ApiErrorBody>()).error.code).toBe("UNAUTHORIZED");
    },
  );

  it("401 for a wrong bearer token", async () => {
    const res = await call("/api/history", ADMIN, { headers: { Authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
  });

  it("has its own rate-limit bucket per IP", async () => {
    const keys: string[] = [];
    const spy = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: true };
      },
    };
    await call(
      "/api/history",
      { ...ADMIN, RATE_LIMITER: spy },
      {
        headers: { Cookie: cookie, "CF-Connecting-IP": "203.0.113.7" },
      },
    );
    expect(keys).toEqual(["history:203.0.113.7"]);
  });

  it("is rate limited", async () => {
    const res = await call(
      "/api/history",
      { ...ADMIN, RATE_LIMITER: denyLimiter },
      {
        headers: { Cookie: cookie },
      },
    );
    expect(res.status).toBe(429);
  });

  it("is not cached by browsers", async () => {
    const res = await call("/api/history", ADMIN, { headers: { Cookie: cookie } });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("deletes one entry, then 404s for it", async () => {
    const id = await saveCheck(
      db,
      { email: "a@b.co", verdict: "unknown", checkedAt: "2026-12-15T09:00:00.000Z" } as CheckResult,
      "web",
    );
    const del = () =>
      call(`/api/history/${id}`, ADMIN, {
        method: "DELETE",
        headers: { Cookie: cookie, Origin: ORIGIN },
      });
    expect((await del()).status).toBe(204);
    expect(await list()).toEqual([]);
    expect((await del()).status).toBe(404);
    const bad = await call("/api/history/not-a-uuid", ADMIN, {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: ORIGIN },
    });
    expect(bad.status).toBe(404);
  });

  it("clears everything (token callers need no Origin)", async () => {
    await saveCheck(
      db,
      { email: "a@b.co", verdict: "unknown", checkedAt: "2026-12-15T09:00:00.000Z" } as CheckResult,
      "api",
    );
    const res = await call("/api/history", ADMIN, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    expect(res.status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it.each([[{}], [{ Origin: "https://evil.example" }]])(
    "403 for a cross-site delete with a session %j",
    async (headers) => {
      await saveCheck(
        db,
        {
          email: "a@b.co",
          verdict: "unknown",
          checkedAt: "2026-12-15T09:00:00.000Z",
        } as CheckResult,
        "web",
      );
      const res = await call("/api/history", ADMIN, {
        method: "DELETE",
        headers: { Cookie: cookie, ...headers },
      });
      expect(res.status).toBe(403);
      expect(await list()).toHaveLength(1);
    },
  );
});
