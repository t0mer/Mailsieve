import type { Env } from "../env";
import { parseTtl } from "./cache";

export const DEFAULT_SECRET_TTL_SECONDS = 30;
export const DEFAULT_CACHE_TTL_SECONDS = 86_400;

export function secretTtl(env: Env): number {
  return parseTtl(env.SECRET_TTL_SECONDS, DEFAULT_SECRET_TTL_SECONDS) || DEFAULT_SECRET_TTL_SECONDS;
}

export function cacheTtl(env: Env): number {
  return parseTtl(env.CACHE_TTL_SECONDS, DEFAULT_CACHE_TTL_SECONDS);
}

export function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}
