import type { DB } from "./lib/db";

export interface AppEnv {
  Bindings: Env & {
    APPS_SCRIPT_URL?: string;
    SHEETS_EXPORT_TOKEN?: string;
  };
  Variables: { db: DB; actor: string | null };
}
