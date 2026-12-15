import type { Env } from "../env";
import { parseTtl } from "./cache";

/** `__Host-` pins the cookie to this exact origin: Secure, Path=/ and no Domain. */
export const SESSION_COOKIE = "__Host-mailsieve_session";
export const DEFAULT_SESSION_TTL_SECONDS = 604_800;

export interface LoginConfig {
  username: string;
  password: string;
  secret: string;
}

/** The admin login, or null when any of its three secrets is unset. */
export function loginConfig(env: Env): LoginConfig | null {
  const username = env.ADMIN_USERNAME?.trim();
  const password = env.ADMIN_PASSWORD;
  const secret = env.SESSION_SECRET;
  if (!username || !password || !secret) return null;
  return { username, password, secret };
}

export function sessionTtl(env: Env): number {
  return (
    parseTtl(env.SESSION_TTL_SECONDS, DEFAULT_SESSION_TTL_SECONDS) || DEFAULT_SESSION_TTL_SECONDS
  );
}

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array | ArrayBuffer) =>
  Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).toString("base64url");

/**
 * The signing key covers the username and password as well as the secret, so
 * changing any of them signs every existing session out.
 */
function signingKey(cfg: LoginConfig): Promise<CryptoKey> {
  const material = encoder.encode(`${cfg.secret}\u0000${cfg.username}\u0000${cfg.password}`);
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function createSession(
  cfg: LoginConfig,
  ttlSeconds: number,
  now: number = Date.now(),
): Promise<string> {
  const iat = Math.floor(now / 1000);
  const payload: SessionPayload = { sub: cfg.username, iat, exp: iat + ttlSeconds };
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await signingKey(cfg), encoder.encode(body));
  return `${body}.${b64url(sig)}`;
}

/** True when `token` carries a valid signature, the current username and an unexpired `exp`. */
export async function verifySession(
  cfg: LoginConfig,
  token: string,
  now: number = Date.now(),
): Promise<boolean> {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return false;
  let sigBytes: Uint8Array;
  try {
    sigBytes = new Uint8Array(Buffer.from(sig, "base64url"));
  } catch {
    return false;
  }
  // subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify(
    "HMAC",
    await signingKey(cfg),
    sigBytes,
    encoder.encode(body),
  );
  if (!valid) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    return (
      payload.sub === cfg.username &&
      typeof payload.exp === "number" &&
      payload.exp > Math.floor(now / 1000)
    );
  } catch {
    return false;
  }
}

export function sessionCookie(token: string, ttlSeconds: number): string {
  return `${SESSION_COOKIE}=${token}; Max-Age=${ttlSeconds}; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict`;
}
