import type { DB } from "./lib/db";

export interface AppEnv {
  Bindings: Env;
  Variables: { db: DB; actor: string | null };
}
