import { Hono } from "hono";
import { cors } from "hono/cors";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./app";
import { allowedOrigins } from "./lib/config";
import { ApiError, UpstreamError } from "./lib/errors";
import { API_SECURITY_HEADERS } from "./lib/headers";
import { createLogger } from "./lib/log";
import { openApiDocument } from "./openapi";
import { authRoutes } from "./routes/auth";
import { checkRoutes } from "./routes/check";
import { healthRoutes } from "./routes/health";
import { historyRoutes } from "./routes/history";
import { usageRoutes } from "./routes/usage";
import { tokenRoutes } from "./routes/tokens";

const app = new Hono<AppEnv>();

app.use("/api/*", async (c, next) => {
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  c.set("requestId", requestId);
  c.set("log", createLogger(c.env.LOG_LEVEL, requestId));
  await next();
  for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) c.header(name, value);
});

// Same-origin by default; ALLOWED_ORIGINS opts specific origins into CORS.
app.use("/api/*", async (c, next) => {
  const origins = allowedOrigins(c.env);
  if (origins.length === 0) return next();
  return cors({
    origin: (origin) => (origins.includes(origin) ? origin : null),
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type"],
    exposeHeaders: ["Retry-After", "X-Mailsieve-Saved"],
    maxAge: 600,
  })(c, next);
});

app.route("/api/health", healthRoutes);
app.route("/api/check", checkRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/tokens", tokenRoutes);
app.route("/api/history", historyRoutes);
app.route("/api/usage", usageRoutes);
app.get("/api/openapi.json", (c) => c.json(openApiDocument));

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
  const res = c.json(apiError.toBody(), apiError.status as ContentfulStatusCode, apiError.headers);
  for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) res.headers.set(name, value);
  return res;
});

export default app;
