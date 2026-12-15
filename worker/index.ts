import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { version } from "../package.json";
import type { AppEnv } from "./app";
import { ApiError, UpstreamError } from "./lib/errors";
import { createLogger } from "./lib/log";
import { checkRoutes } from "./routes/check";

const app = new Hono<AppEnv>();

app.use("/api/*", async (c, next) => {
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  c.set("requestId", requestId);
  c.set("log", createLogger(c.env.LOG_LEVEL, requestId));
  await next();
});

app.get("/api/health", (c) => c.json({ status: "ok", version, upstream: "unreachable" }));
app.route("/api/check", checkRoutes);

app.all("/api/*", () => {
  throw new ApiError("NOT_FOUND", "No such API endpoint");
});

// Anything else that reaches the Worker is a static asset (with SPA fallback).
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  let apiError: ApiError;
  if (err instanceof ApiError) apiError = err;
  else if (err instanceof UpstreamError) apiError = err.toApiError();
  else {
    // Never leak stack traces to clients; log them instead.
    c.get("log")?.error("unhandled error", { error: String(err), stack: (err as Error).stack });
    apiError = new ApiError("INTERNAL", "Something went wrong");
  }
  if (apiError.status >= 500) {
    c.get("log")?.warn("request failed", { code: apiError.code, message: apiError.message });
  }
  return c.json(apiError.toBody(), apiError.status as ContentfulStatusCode, apiError.headers);
});

export default app;
