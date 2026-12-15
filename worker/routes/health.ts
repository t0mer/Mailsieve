import { Hono } from "hono";
import type { HealthResponse } from "@shared/types";
import { version } from "../../package.json";
import type { AppEnv } from "../app";
import { secretTtl } from "../lib/config";
import { mailboxlayer } from "../upstream/mailboxlayer";

export const HEALTH_PROBE_TTL_MS = 60_000;

let probe: { at: number; reachable: Promise<boolean> } | null = null;

/** Test hook. */
export function resetHealthProbe(): void {
  probe = null;
}

export const healthRoutes = new Hono<AppEnv>().get("/", async (c) => {
  if (!probe || Date.now() - probe.at >= HEALTH_PROBE_TTL_MS) {
    probe = {
      at: Date.now(),
      reachable: mailboxlayer.probe({ secretTtlSeconds: secretTtl(c.env), log: c.get("log") }),
    };
  }
  const body: HealthResponse = {
    status: "ok",
    version,
    upstream: (await probe.reachable) ? "reachable" : "unreachable",
  };
  return c.json(body, 200, { "Cache-Control": "no-store" });
});
