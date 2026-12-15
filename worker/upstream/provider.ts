import type { Logger } from "../lib/log";

export interface ProviderOptions {
  /** How long a fetched request secret (or similar credential) may be reused. */
  secretTtlSeconds: number;
  log: Logger;
}

/**
 * An email-verification upstream. `check` resolves to the provider's raw
 * success payload or throws an `UpstreamError`. Only mailboxlayer exists today.
 */
export interface Provider {
  readonly name: string;
  check(email: string, options: ProviderOptions): Promise<Record<string, unknown>>;
  /** Reachability probe for /api/health. Never throws. */
  probe(options: ProviderOptions): Promise<boolean>;
}
