import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { AuthSession } from "@shared/types";
import type { AppEnv } from "../app";
import { digestEqual } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import { readJsonObject, requireSameOrigin } from "../lib/request";
import {
  clearedSessionCookie,
  createSession,
  loginConfig,
  SESSION_COOKIE,
  sessionCookie,
  sessionTtl,
  verifySession,
} from "../lib/session";

const NO_STORE = { "Cache-Control": "no-store" };

export const authRoutes = new Hono<AppEnv>()
  .get("/session", async (c) => {
    const cfg = loginConfig(c.env);
    const cookie = getCookie(c, SESSION_COOKIE);
    const authenticated = !!cfg && !!cookie && (await verifySession(cfg, cookie));
    const body: AuthSession = {
      authenticated,
      username: authenticated && cfg ? cfg.username : null,
      loginEnabled: cfg !== null,
    };
    return c.json(body, 200, NO_STORE);
  })
  .post("/login", async (c) => {
    requireSameOrigin(c);
    // Its own, stricter limiter: password guessing is throttled per IP.
    await enforceRateLimit(c.env.LOGIN_LIMITER, c.req.header("CF-Connecting-IP") ?? "unknown");
    const cfg = loginConfig(c.env);
    if (!cfg) throw new ApiError("LOGIN_DISABLED", "Login isn't configured on this server");

    const body = await readJsonObject(c);
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    // Both comparisons always run, so timing doesn't reveal which one failed.
    const userOk = digestEqual(username, cfg.username);
    const passOk = digestEqual(password, cfg.password);
    if (!userOk || !passOk) {
      c.get("log").warn("login failed");
      throw new ApiError("UNAUTHORIZED", "Wrong username or password");
    }

    const ttl = sessionTtl(c.env);
    const token = await createSession(cfg, ttl);
    c.get("log").info("login");
    return c.body(null, 204, { ...NO_STORE, "Set-Cookie": sessionCookie(token, ttl) });
  })
  .post("/logout", (c) => {
    requireSameOrigin(c);
    return c.body(null, 204, { ...NO_STORE, "Set-Cookie": clearedSessionCookie() });
  });
