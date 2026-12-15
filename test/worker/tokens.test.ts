import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { ApiErrorBody, ApiTokenInfo, CreatedApiToken } from "../../shared/types";
import { ensureSchema, resetSchemaCache } from "../../worker/lib/db";
import { createSession, SESSION_COOKIE } from "../../worker/lib/session";
import {
  createToken,
  findToken,
  hashToken,
  listTokens,
  needsTouch,
  revokeToken,
  TOKEN_LIMIT,
  touchToken,
} from "../../worker/lib/tokens";
import { call, denyLimiter, resetTokens } from "./helpers";

const ADMIN = {
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "pw-for-tests",
  SESSION_SECRET: "secret-for-tests",
};
const ORIGIN = "https://mailsieve.test";
const db = env.HISTORY_DB;

let cookie = "";
beforeEach(async () => {
  await resetTokens(db);
  const session = await createSession(
    {
      username: ADMIN.ADMIN_USERNAME,
      password: ADMIN.ADMIN_PASSWORD,
      secret: ADMIN.SESSION_SECRET,
    },
    60,
  );
  cookie = `${SESSION_COOKIE}=${session}`;
});

const create = (
  name: unknown,
  headers: Record<string, string> = { Cookie: cookie, Origin: ORIGIN },
) =>
  call("/api/tokens", ADMIN, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ name }),
  });

const list = async () =>
  (
    await (
      await call("/api/tokens", ADMIN, { headers: { Cookie: cookie } })
    ).json<{
      tokens: ApiTokenInfo[];
    }>()
  ).tokens;

describe("token storage", () => {
  it("stores only a hash and finds the token by it", async () => {
    const { token, entry } = await createToken(db, "CI");
    expect(token).toMatch(/^ms_[A-Za-z0-9_-]{43}$/);
    expect(entry.prefix).toBe(token.slice(0, 7));
    const row = await db
      .prepare("SELECT * FROM api_tokens WHERE id = ?")
      .bind(entry.id)
      .first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.token_hash).toBe(await hashToken(token));
    expect(await findToken(db, token)).toEqual({ id: entry.id, lastUsedAt: null });
    expect(await findToken(db, `${token}x`)).toBeNull();
    expect(await findToken(db, "not-a-token")).toBeNull();
  });

  it("touches last-used at most once a minute", async () => {
    const { entry } = await createToken(db, "CI");
    await touchToken(db, entry.id, 1_000_000);
    await touchToken(db, entry.id, 1_030_000);
    expect((await listTokens(db))[0]?.lastUsedAt).toBe(new Date(1_000_000).toISOString());
    await touchToken(db, entry.id, 1_061_000);
    expect((await listTokens(db))[0]?.lastUsedAt).toBe(new Date(1_061_000).toISOString());
  });

  it(`caps the number of tokens at ${TOKEN_LIMIT}`, async () => {
    for (let i = 0; i < TOKEN_LIMIT; i++) await createToken(db, `t${i}`);
    await expect(createToken(db, "one too many")).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
  });

  it("revoking keeps the row for usage but the token stops working", async () => {
    const { token, entry } = await createToken(db, "CI");
    expect(await revokeToken(db, entry.id)).toBe(true);
    expect(await findToken(db, token)).toBeNull();
    expect(await listTokens(db)).toEqual([]);
    const row = await db
      .prepare("SELECT name, revoked_at FROM api_tokens WHERE id = ?")
      .bind(entry.id)
      .first<{ name: string; revoked_at: number | null }>();
    expect(row?.name).toBe("CI");
    expect(row?.revoked_at).toEqual(expect.any(Number));
    expect(await revokeToken(db, entry.id)).toBe(false);
  });

  it("revoked tokens don't count toward the cap", async () => {
    const created = [];
    for (let i = 0; i < TOKEN_LIMIT; i++) created.push(await createToken(db, `t${i}`));
    await revokeToken(db, created[0]?.entry.id ?? "");
    await expect(createToken(db, "replacement")).resolves.toMatchObject({
      entry: { name: "replacement" },
    });
  });

  it("upgrades a database from the previous release", async () => {
    await listTokens(db);
    await db.prepare("ALTER TABLE api_tokens DROP COLUMN revoked_at").run();
    await db.prepare("DROP TABLE api_usage").run();
    resetSchemaCache(db);
    await expect(listTokens(db)).resolves.toEqual([]);
    const col = await db
      .prepare("SELECT 1 AS ok FROM pragma_table_info('api_tokens') WHERE name = 'revoked_at'")
      .first<number>("ok");
    expect(col).toBe(1);
    const table = await db
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'api_usage'")
      .first<number>("ok");
    expect(table).toBe(1);
  });

  it("upgrades safely when two isolates migrate at once", async () => {
    await listTokens(db);
    await db.prepare("ALTER TABLE api_tokens DROP COLUMN revoked_at").run();
    resetSchemaCache(db);
    // A second handle on the same database stands in for another isolate.
    const other = new Proxy(db, {
      get(target, prop) {
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    await expect(Promise.all([ensureSchema(db), ensureSchema(other)])).resolves.toBeDefined();
  });

  it("keeps the cap when creates run in parallel", async () => {
    for (let i = 0; i < TOKEN_LIMIT - 1; i++) await createToken(db, `t${i}`);
    const results = await Promise.allSettled([createToken(db, "a"), createToken(db, "b")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listTokens(db)).toHaveLength(TOKEN_LIMIT);
  });

  it("only asks for a last-used write when the stored time is a minute old", () => {
    expect(needsTouch({ id: "x", lastUsedAt: null }, 1_000_000)).toBe(true);
    expect(needsTouch({ id: "x", lastUsedAt: 970_000 }, 1_000_000)).toBe(false);
    expect(needsTouch({ id: "x", lastUsedAt: 939_000 }, 1_000_000)).toBe(true);
  });

  it("a failed last-used write doesn't fail the request", async () => {
    const { token } = await createToken(db, "CI");
    const failingUpdates = new Proxy(db, {
      get(target, prop) {
        if (prop === "prepare") {
          return (sql: string) => {
            if (sql.startsWith("UPDATE")) throw new Error("write failed");
            return target.prepare(sql);
          };
        }
        const value: unknown = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const res = await call(
      "/api/history",
      { ...ADMIN, HISTORY_DB: failingUpdates },
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(res.status).toBe(200);
  });
});

describe("/api/tokens", () => {
  it("creates a token, returns it once, and lists it without the secret", async () => {
    const res = await create("  CRM sync  ");
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const created = await res.json<CreatedApiToken>();
    expect(created.entry).toMatchObject({ name: "CRM sync", lastUsedAt: null });

    const listRes = await call("/api/tokens", ADMIN, { headers: { Cookie: cookie } });
    const text = await listRes.text();
    expect(text).not.toContain(created.token);
    expect(text).not.toContain("hash");
    expect(JSON.parse(text)).toEqual({ tokens: [created.entry] });
  });

  it.each([[""], ["   "], ["x".repeat(65)], [42], [null]])("400 for name %j", async (name) => {
    const res = await create(name);
    expect(res.status).toBe(400);
    expect((await res.json<ApiErrorBody>()).error.code).toBe("INVALID_REQUEST");
  });

  it("revokes a token so it no longer works", async () => {
    const { token, entry } = await createToken(db, "CI");
    const res = await call(`/api/tokens/${entry.id}`, ADMIN, {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: ORIGIN },
    });
    expect(res.status).toBe(204);
    expect(await list()).toEqual([]);
    expect(await findToken(db, token)).toBeNull();
    const again = await call(`/api/tokens/${entry.id}`, ADMIN, {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: ORIGIN },
    });
    expect(again.status).toBe(404);
  });

  it("401 when signed out", async () => {
    expect((await call("/api/tokens", ADMIN)).status).toBe(401);
    expect((await create("x", { Origin: ORIGIN })).status).toBe(401);
  });

  it("an API token can't list, create or revoke tokens", async () => {
    const { token, entry } = await createToken(db, "CI");
    const auth = { Authorization: `Bearer ${token}` };
    expect((await call("/api/tokens", ADMIN, { headers: auth })).status).toBe(401);
    expect((await create("x", { ...auth, Origin: ORIGIN })).status).toBe(401);
    const del = await call(`/api/tokens/${entry.id}`, ADMIN, {
      method: "DELETE",
      headers: { ...auth, Origin: ORIGIN },
    });
    expect(del.status).toBe(401);
    expect(await listTokens(db)).toHaveLength(1);
  });

  it("a signed-in admin can manage tokens even when a bearer header is also sent", async () => {
    const { token } = await createToken(db, "CI");
    for (const authorization of [`Bearer ${token}`, "Bearer ms_wrong"]) {
      const res = await call("/api/tokens", ADMIN, {
        headers: { Cookie: cookie, Authorization: authorization },
      });
      expect(res.status).toBe(200);
    }
  });

  it("explains that sign-in is needed", async () => {
    const res = await call("/api/tokens", ADMIN, { headers: { Authorization: "Bearer ms_x" } });
    expect(res.status).toBe(401);
    expect((await res.json<ApiErrorBody>()).error.message).toBe("Sign in to manage API tokens");
  });

  it.each([[{}], [{ Origin: "https://evil.example" }]])(
    "403 for a cross-site change %j",
    async (origin) => {
      const { entry } = await createToken(db, "CI");
      expect((await create("x", { Cookie: cookie, ...origin })).status).toBe(403);
      const del = await call(`/api/tokens/${entry.id}`, ADMIN, {
        method: "DELETE",
        headers: { Cookie: cookie, ...origin },
      });
      expect(del.status).toBe(403);
      expect(await listTokens(db)).toHaveLength(1);
    },
  );

  it("is rate limited in its own bucket", async () => {
    const keys: string[] = [];
    const limiter: RateLimit = {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: true };
      },
    };
    await call(
      "/api/tokens",
      { ...ADMIN, RATE_LIMITER: limiter },
      {
        headers: { Cookie: cookie, "CF-Connecting-IP": "203.0.113.7" },
      },
    );
    expect(keys).toEqual(["tokens:203.0.113.7"]);
    const res = await call(
      "/api/tokens",
      { ...ADMIN, RATE_LIMITER: denyLimiter },
      {
        headers: { Cookie: cookie },
      },
    );
    expect(res.status).toBe(429);
  });

  it("is documented in the OpenAPI spec", async () => {
    const spec = await (await call("/api/openapi.json")).json<{ paths: Record<string, unknown> }>();
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining(["/api/tokens", "/api/tokens/{id}"]),
    );
  });
});
