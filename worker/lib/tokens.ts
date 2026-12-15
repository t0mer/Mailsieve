import type { ApiTokenInfo, CreatedApiToken } from "@shared/types";
import { ensureSchema } from "./db";
import { ApiError } from "./errors";

/** Most tokens that can exist at once. */
export const TOKEN_LIMIT = 20;
export const TOKEN_NAME_MAX = 64;
const TOKEN_PREFIX = "ms_";
/** Characters of the token kept (in the clear) to tell tokens apart in the list. */
const PREFIX_LENGTH = 7;
/** last_used_at is written at most this often per token. */
const TOUCH_INTERVAL_MS = 60_000;

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Tokens carry 256 random bits, so an unsalted SHA-256 is enough to store
 * them: the hash can't be reversed or brute-forced.
 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Row {
  id: string;
  name: string;
  prefix: string;
  created_at: number;
  last_used_at: number | null;
}

const toInfo = (row: Row): ApiTokenInfo => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  createdAt: new Date(row.created_at).toISOString(),
  lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at).toISOString(),
});

export function parseTokenName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > TOKEN_NAME_MAX) {
    throw new ApiError("INVALID_REQUEST", `Token name must be 1–${TOKEN_NAME_MAX} characters`);
  }
  return name;
}

/** Creates a token; the plaintext is returned here and never stored. */
export async function createToken(db: D1Database, name: string): Promise<CreatedApiToken> {
  await ensureSchema(db);
  const token = TOKEN_PREFIX + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const row: Row = {
    id: crypto.randomUUID(),
    name,
    prefix: token.slice(0, PREFIX_LENGTH),
    created_at: Date.now(),
    last_used_at: null,
  };
  // The limit is checked inside the INSERT, so parallel requests can't overshoot it.
  const { meta } = await db
    .prepare(
      `INSERT INTO api_tokens (id, name, prefix, token_hash, created_at)
       SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM api_tokens WHERE revoked_at IS NULL) < ?`,
    )
    .bind(row.id, row.name, row.prefix, await hashToken(token), row.created_at, TOKEN_LIMIT)
    .run();
  if (meta.changes === 0) {
    throw new ApiError(
      "INVALID_REQUEST",
      `You can have at most ${TOKEN_LIMIT} tokens. Revoke one first.`,
    );
  }
  return { token, entry: toInfo(row) };
}

/** Newest first. Never includes the hash. */
export async function listTokens(db: D1Database): Promise<ApiTokenInfo[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      "SELECT id, name, prefix, created_at, last_used_at FROM api_tokens WHERE revoked_at IS NULL ORDER BY created_at DESC, rowid DESC",
    )
    .all<Row>();
  return results.map(toInfo);
}

export async function revokeToken(db: D1Database, id: string): Promise<boolean> {
  await ensureSchema(db);
  // Revoked rows stay so their names still label past usage.
  const { meta } = await db
    .prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(Date.now(), id)
    .run();
  return meta.changes > 0;
}

export interface FoundToken {
  id: string;
  lastUsedAt: number | null;
}

/** The token's id and last use, or null when it doesn't exist (or was revoked). */
export async function findToken(db: D1Database, token: string): Promise<FoundToken | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  await ensureSchema(db);
  const row = await db
    .prepare("SELECT id, last_used_at FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(await hashToken(token))
    .first<{ id: string; last_used_at: number | null }>();
  return row ? { id: row.id, lastUsedAt: row.last_used_at } : null;
}

/** Whether last_used_at is old enough to be worth writing again. */
export function needsTouch(found: FoundToken, now = Date.now()): boolean {
  return found.lastUsedAt === null || found.lastUsedAt < now - TOUCH_INTERVAL_MS;
}

/** Records use. Callers skip it when needsTouch() is false; the WHERE guards races. */
export async function touchToken(db: D1Database, id: string, now = Date.now()): Promise<void> {
  await db
    .prepare(
      "UPDATE api_tokens SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)",
    )
    .bind(now, id, now - TOUCH_INTERVAL_MS)
    .run();
}
