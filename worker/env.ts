/** Bindings and vars from wrangler.jsonc. Secrets are optional. */
export interface Env {
  ASSETS: Fetcher;
  RATE_LIMITER: RateLimit;
  SECRET_TTL_SECONDS?: string;
  CACHE_TTL_SECONDS?: string;
  ALLOWED_ORIGINS?: string;
  LOG_LEVEL?: string;
  API_TOKEN?: string;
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
