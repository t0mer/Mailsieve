import { Hono } from "hono";
import type { AppEnv } from "../app";
import { requireAuthenticated } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { clearHistory, deleteEntry, listHistory } from "../lib/history";
import { enforceRateLimit } from "../lib/ratelimit";
import { requireSameOrigin } from "../lib/request";
import { trackUsage } from "../lib/usage";

const NO_STORE = { "Cache-Control": "no-store" };
const ID_PATTERN = /^[0-9a-f-]{36}$/;

export const historyRoutes = new Hono<AppEnv>()
  .use(trackUsage("history"))
  // Rate limit first so bearer-token guessing is throttled here too. History has its
  // own bucket per IP, so a Bulk run's checks can't lock the admin out of it.
  .use(async (c, next) => {
    await enforceRateLimit(
      c.env.RATE_LIMITER,
      c.req.header("CF-Connecting-IP") ?? "unknown",
      "history",
    );
    const caller = await requireAuthenticated(c);
    // A browser session must prove the change comes from this site (CSRF).
    if (c.req.method !== "GET" && caller === "session") requireSameOrigin(c);
    c.set("caller", caller);
    await next();
  })
  .get("/", async (c) => c.json({ entries: await listHistory(c.env.HISTORY_DB) }, 200, NO_STORE))
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID_PATTERN.test(id) || !(await deleteEntry(c.env.HISTORY_DB, id))) {
      throw new ApiError("NOT_FOUND", "No such history entry");
    }
    return c.body(null, 204);
  })
  .delete("/", async (c) => {
    await clearHistory(c.env.HISTORY_DB);
    c.get("log").info("history cleared", { caller: c.get("caller") });
    return c.body(null, 204);
  });
