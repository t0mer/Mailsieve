import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import notFound from "../fixtures/check-not-found.json";
import type { ApiErrorBody, CheckResult, HistoryEntry } from "../../shared/types";
import { clearHistory, listHistory, saveCheck } from "../../worker/lib/history";
import { createSession, SESSION_COOKIE } from "../../worker/lib/session";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import { call, denyLimiter, json, mockUpstream, uniqueEmail } from "./helpers";

const ADMIN = {
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "pw-for-tests",
  SESSION_SECRET: "secret-for-tests",
  API_TOKEN: "api-token-for-tests",
  CACHE_TTL_SECONDS: "0",
};
const ORIGIN = "https://mailsieve.test";
const db = env.HISTORY_DB;

let cookie = "";
beforeEach(async () => {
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
    expect((await check(a, { Cookie: cookie })).status).toBe(200);
    expect((await check(b, { Authorization: `Bearer ${ADMIN.API_TOKEN}` })).status).toBe(200);

    const entries = await list();
    expect(entries.map((e) => [e.email, e.source])).toEqual([
      [b, "api"],
      [a, "web"],
    ]);
    expect(entries[0]).toMatchObject({ verdict: "deliverable", cached: false });
    expect(entries[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("does not save anonymous checks", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => asUpstream(email, deliverable) });
    expect((await check(email)).status).toBe(200);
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
  });

  it("a cache hit is saved too", async () => {
    const email = uniqueEmail();
    const { calls } = mockUpstream({ check: () => asUpstream(email, deliverable) });
    const cached = { ...ADMIN, CACHE_TTL_SECONDS: "60" };
    await call(`/api/check?email=${email}`, cached, { headers: { Cookie: cookie } });
    const second = await call(`/api/check?email=${email}`, cached, { headers: { Cookie: cookie } });
    expect((await second.json<CheckResult>()).cached).toBe(true);
    expect(calls.check).toHaveLength(1);
    expect(await list()).toHaveLength(2);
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
        cached: true,
      }) as unknown as CheckResult;
    for (const n of [1, 2, 3, 4, 5]) await saveCheck(db, result(`u${n}@x.co`), "web", 3);
    const entries = await listHistory(db);
    expect(entries.map((e) => e.email)).toEqual(["u5@x.co", "u4@x.co", "u3@x.co"]);
    expect(entries.every((e) => e.cached === false)).toBe(true);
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
    const id = await saveCheck(db, { email: "a@b.co", verdict: "unknown" } as CheckResult, "web");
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
    await saveCheck(db, { email: "a@b.co", verdict: "unknown" } as CheckResult, "api");
    const res = await call("/api/history", ADMIN, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ADMIN.API_TOKEN}` },
    });
    expect(res.status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it.each([[{}], [{ Origin: "https://evil.example" }]])(
    "403 for a cross-site delete with a session %j",
    async (headers) => {
      await saveCheck(db, { email: "a@b.co", verdict: "unknown" } as CheckResult, "web");
      const res = await call("/api/history", ADMIN, {
        method: "DELETE",
        headers: { Cookie: cookie, ...headers },
      });
      expect(res.status).toBe(403);
      expect(await list()).toHaveLength(1);
    },
  );
});
