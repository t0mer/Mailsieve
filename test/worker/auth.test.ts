import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import type { ApiErrorBody, AuthSession } from "../../shared/types";
import {
  createSession,
  loginConfig,
  SESSION_COOKIE,
  verifySession,
  type LoginConfig,
} from "../../worker/lib/session";
import { resetSecretCache } from "../../worker/upstream/mailboxlayer";
import { call, denyLimiter, json, mockUpstream, uniqueEmail } from "./helpers";

const ADMIN = {
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "correct horse battery staple",
  SESSION_SECRET: "test-session-secret-0123456789",
};
const ORIGIN = "https://mailsieve.test";
const CFG: LoginConfig = {
  username: "admin",
  password: ADMIN.ADMIN_PASSWORD,
  secret: ADMIN.SESSION_SECRET,
};

beforeEach(() => resetSecretCache());
afterEach(() => vi.restoreAllMocks());

const login = (
  body: unknown,
  env: Record<string, unknown> = ADMIN,
  headers: Record<string, string> = {},
) =>
  call("/api/auth/login", env, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

function sessionToken(res: Response): string {
  const header = res.headers.get("Set-Cookie") ?? "";
  const match = new RegExp(`${SESSION_COOKIE}=([^;]*)`).exec(header);
  return match?.[1] ?? "";
}

const session = async (cookie?: string, env: Record<string, unknown> = ADMIN) =>
  (
    await call(
      "/api/auth/session",
      env,
      cookie ? { headers: { Cookie: `${SESSION_COOKIE}=${cookie}` } } : {},
    )
  ).json<AuthSession>();

describe("session tokens", () => {
  it("round-trips and rejects tampering", async () => {
    const token = await createSession(CFG, 60);
    expect(await verifySession(CFG, token)).toBe(true);
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "admin", iat: 0, exp: 9e9 })).toString(
      "base64url",
    );
    expect(await verifySession(CFG, `${forged}.${sig}`)).toBe(false);
    expect(await verifySession(CFG, `${body}.${sig}x`)).toBe(false);
    expect(await verifySession(CFG, `${body}`)).toBe(false);
    expect(await verifySession(CFG, `${token}.extra`)).toBe(false);
  });

  it("expires", async () => {
    const now = Date.now();
    const token = await createSession(CFG, 60, now);
    expect(await verifySession(CFG, token, now + 59_000)).toBe(true);
    expect(await verifySession(CFG, token, now + 60_000)).toBe(false);
  });

  it("is invalidated by a password, username or secret change", async () => {
    const token = await createSession(CFG, 60);
    expect(await verifySession({ ...CFG, password: "new" }, token)).toBe(false);
    expect(await verifySession({ ...CFG, username: "root" }, token)).toBe(false);
    expect(await verifySession({ ...CFG, secret: "other" }, token)).toBe(false);
  });

  it("login is disabled unless all three secrets are set", () => {
    expect(loginConfig(ADMIN as never)).not.toBeNull();
    for (const key of Object.keys(ADMIN)) {
      expect(loginConfig({ ...ADMIN, [key]: "" } as never)).toBeNull();
    }
  });
});

describe("/api/auth", () => {
  it("logs in, reports the session, and logs out", async () => {
    const res = await login({ username: "admin", password: ADMIN.ADMIN_PASSWORD });
    expect(res.status).toBe(204);
    const cookie = res.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(/^__Host-mailsieve_session=/);
    for (const attr of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=604800"]) {
      expect(cookie).toContain(attr);
    }
    expect(cookie).not.toMatch(/Domain=/i);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const token = sessionToken(res);
    expect(await session(token)).toEqual({
      authenticated: true,
      username: "admin",
      loginEnabled: true,
    });
    expect(await session()).toEqual({ authenticated: false, username: null, loginEnabled: true });

    const out = await call("/api/auth/logout", ADMIN, {
      method: "POST",
      headers: { Origin: ORIGIN },
    });
    expect(out.status).toBe(204);
    expect(out.headers.get("Set-Cookie")).toMatch(/__Host-mailsieve_session=; Max-Age=0/);
  });

  it.each([
    [{ username: "admin", password: "wrong" }],
    [{ username: "Admin", password: ADMIN.ADMIN_PASSWORD }],
    [{ username: "admin" }],
    [{}],
    ["not an object"],
  ])("401 for bad credentials %j", async (body) => {
    const res = await login(body);
    expect(res.status).toBe(401);
    expect((await res.json<ApiErrorBody>()).error.code).toBe("UNAUTHORIZED");
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("503 LOGIN_DISABLED when the secrets are unset", async () => {
    const res = await login({ username: "a", password: "b" }, {});
    expect(res.status).toBe(503);
    expect((await res.json<ApiErrorBody>()).error.code).toBe("LOGIN_DISABLED");
    expect(await session(undefined, {})).toMatchObject({
      loginEnabled: false,
      authenticated: false,
    });
  });

  it("429 from the login limiter, checked before the password", async () => {
    const res = await login(
      { username: "admin", password: ADMIN.ADMIN_PASSWORD },
      {
        ...ADMIN,
        LOGIN_LIMITER: denyLimiter,
      },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it.each([[{}], [{ Origin: "https://evil.example" }], [{ Origin: "null" }]])(
    "403 for a cross-site login %j",
    async (headers) => {
      const res = await call("/api/auth/login", ADMIN, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ username: "admin", password: ADMIN.ADMIN_PASSWORD }),
      });
      expect(res.status).toBe(403);
      expect((await res.json<ApiErrorBody>()).error.code).toBe("FORBIDDEN");
    },
  );

  it("403 for a cross-site logout", async () => {
    const res = await call("/api/auth/logout", ADMIN, {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });

  it("ignores a session signed with another secret", async () => {
    const token = await createSession({ ...CFG, secret: "attacker" }, 60);
    expect((await session(token)).authenticated).toBe(false);
  });
});

describe("/api/check callers", () => {
  it("accepts a session cookie", async () => {
    const email = uniqueEmail();
    mockUpstream({ check: () => json({ ...deliverable, email }) });
    const token = sessionToken(await login({ username: "admin", password: ADMIN.ADMIN_PASSWORD }));
    const res = await call(`/api/check?email=${email}`, ADMIN, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(res.status).toBe(200);
  });
});
