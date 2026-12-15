import { Hono } from "hono";
import type { AppEnv } from "../app";
import { requireSession } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import { readJsonObject, requireSameOrigin } from "../lib/request";
import { createToken, listTokens, parseTokenName, revokeToken } from "../lib/tokens";

const NO_STORE = { "Cache-Control": "no-store" };
const ID_PATTERN = /^[0-9a-f-]{36}$/;

/** Token management is for the signed-in admin only: a token can't mint or revoke tokens. */
export const tokenRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    await enforceRateLimit(
      c.env.RATE_LIMITER,
      c.req.header("CF-Connecting-IP") ?? "unknown",
      "tokens",
    );
    await requireSession(c);
    // Changes must come from this site (CSRF).
    if (c.req.method !== "GET") requireSameOrigin(c);
    await next();
  })
  .get("/", async (c) => c.json({ tokens: await listTokens(c.env.HISTORY_DB) }, 200, NO_STORE))
  .post("/", async (c) => {
    const body = await readJsonObject(c);
    const name = parseTokenName(body?.name);
    const created = await createToken(c.env.HISTORY_DB, name);
    c.get("log").info("api token created", { tokenId: created.entry.id });
    return c.json(created, 201, NO_STORE);
  })
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID_PATTERN.test(id) || !(await revokeToken(c.env.HISTORY_DB, id))) {
      throw new ApiError("NOT_FOUND", "No such token");
    }
    c.get("log").info("api token revoked", { tokenId: id });
    return c.body(null, 204);
  });
