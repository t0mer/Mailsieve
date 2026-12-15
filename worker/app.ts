import type { Context } from "hono";
import type { Env } from "./env";
import type { Logger } from "./lib/log";

export interface AppVariables {
  requestId: string;
  log: Logger;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
export type AppContext = Context<AppEnv>;
