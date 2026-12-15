import { Hono } from "hono";
import { version } from "../package.json";
import type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ status: "ok", version, upstream: "unreachable" }));

// Anything else that reaches the Worker is a static asset (with SPA fallback).
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
