import type { Context } from "hono";
import type { Env } from "./env";
import type { Caller } from "./lib/auth";
import type { Logger } from "./lib/log";

export interface AppVariables {
  requestId: string;
  log: Logger;
  /** Set by /api/check before the handler runs. */
  caller: Caller;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
export type AppContext = Context<AppEnv>;
