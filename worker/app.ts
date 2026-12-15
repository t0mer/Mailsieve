import type { Context } from "hono";
import type { CheckResult } from "@shared/types";
import type { Env } from "./env";
import type { Caller } from "./lib/auth";
import type { Logger } from "./lib/log";

export interface AppVariables {
  requestId: string;
  log: Logger;
  /** Set by /api/check before the handler runs. */
  caller: Caller;
  /** The API token's id when `caller` is "token". */
  tokenId?: string;
  /** The result /api/check returned, for usage tracking. */
  checkResult?: CheckResult;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
export type AppContext = Context<AppEnv>;
