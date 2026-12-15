/** Bindings and vars from wrangler.jsonc. Secrets are optional. */
export interface Env {
  ASSETS: Fetcher;
  RATE_LIMITER: RateLimit;
  LOGIN_LIMITER: RateLimit;
  HISTORY_DB: D1Database;
  SECRET_TTL_SECONDS?: string;
  CACHE_TTL_SECONDS?: string;
  ALLOWED_ORIGINS?: string;
  LOG_LEVEL?: string;
  SESSION_TTL_SECONDS?: string;
  API_TOKEN?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

type MailsieveEnv = Env;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- augmenting the runtime's Cloudflare.Env
  namespace Cloudflare {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merge
    interface Env extends MailsieveEnv {}
    interface GlobalProps {
      mainModule: typeof import("./index");
    }
  }
}
