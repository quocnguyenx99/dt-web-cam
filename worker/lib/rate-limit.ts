import { eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { settings } from "../db/schema";
import type { AppEnv } from "../types";
import type { DB } from "./db";

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
export const LOGIN_IP_MAX_FAILS = 5;
export const LOGIN_GLOBAL_MAX_FAILS = 50;
export const LOGIN_LOCKED_MESSAGE = "Sai mật khẩu quá nhiều lần, thử lại sau 15 phút";

export const LOOKUP_WINDOW_MS = 60 * 1000;
export const LOOKUP_MAX_REQUESTS = 20;

const LOGIN_FAIL_IP_PREFIX = "login_fail:";
const LOGIN_FAIL_GLOBAL_KEY = "login_fail_global";
const LOOKUP_RL_PREFIX = "lookup_rl:";

export interface LoginFailureState {
  count: number;
  windowStart: number;
  lockedUntil: number | null;
}

export interface RateLimitWindowState {
  count: number;
  windowStart: number;
}

export function getClientIp(c: Context<AppEnv>): string {
  const raw = c.req.header("cf-connecting-ip")?.trim() || c.req.header("x-real-ip")?.trim() || "local";
  return raw.slice(0, 64) || "local";
}

export function loginFailIpKey(ip: string): string {
  return `${LOGIN_FAIL_IP_PREFIX}${ip}`;
}

export function lookupRateLimitKey(ip: string): string {
  return `${LOOKUP_RL_PREFIX}${ip}`;
}

function canUseSettingsStore(db: DB): boolean {
  const candidate = db as unknown as { select?: unknown; insert?: unknown; delete?: unknown };
  return (
    typeof candidate?.select === "function" &&
    typeof candidate?.insert === "function" &&
    typeof candidate?.delete === "function"
  );
}

function parseLoginFailureState(raw: string | undefined): LoginFailureState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LoginFailureState>;
    if (typeof parsed.count !== "number" || typeof parsed.windowStart !== "number") return null;
    return {
      count: parsed.count,
      windowStart: parsed.windowStart,
      lockedUntil: typeof parsed.lockedUntil === "number" ? parsed.lockedUntil : null,
    };
  } catch {
    return null;
  }
}

function parseRateLimitWindowState(raw: string | undefined): RateLimitWindowState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RateLimitWindowState>;
    if (typeof parsed.count !== "number" || typeof parsed.windowStart !== "number") return null;
    return { count: parsed.count, windowStart: parsed.windowStart };
  } catch {
    return null;
  }
}

export async function checkLoginLockout(db: DB, ip: string, now = Date.now()): Promise<{ locked: boolean }> {
  if (!canUseSettingsStore(db)) return { locked: false };
  const ipKey = loginFailIpKey(ip);
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [ipKey, LOGIN_FAIL_GLOBAL_KEY]));

  for (const row of rows) {
    const state = parseLoginFailureState(row.value);
    if (state && state.lockedUntil !== null && now < state.lockedUntil) {
      return { locked: true };
    }
  }
  return { locked: false };
}

async function incrementLoginFailureKey(
  db: DB,
  key: string,
  maxFails: number,
  now: number,
): Promise<LoginFailureState> {
  const initialValue = JSON.stringify({
    count: 1,
    windowStart: now,
    lockedUntil: maxFails <= 1 ? now + LOGIN_LOCK_MS : null,
  } satisfies LoginFailureState);

  const lockUntilTarget = now + LOGIN_LOCK_MS;

  const updated = await db
    .insert(settings)
    .values({ key, value: initialValue })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value: sql`CASE
          WHEN json_valid(${settings.value}) = 1
            AND json_extract(${settings.value}, '$.lockedUntil') IS NOT NULL
            AND CAST(json_extract(${settings.value}, '$.lockedUntil') AS INTEGER) > ${now}
          THEN ${settings.value}
          WHEN json_valid(${settings.value}) = 1
            AND (${now} - COALESCE(CAST(json_extract(${settings.value}, '$.windowStart') AS INTEGER), 0)) < ${LOGIN_WINDOW_MS}
          THEN json_object(
            'count', COALESCE(CAST(json_extract(${settings.value}, '$.count') AS INTEGER), 0) + 1,
            'windowStart', COALESCE(CAST(json_extract(${settings.value}, '$.windowStart') AS INTEGER), ${now}),
            'lockedUntil', CASE
              WHEN COALESCE(CAST(json_extract(${settings.value}, '$.count') AS INTEGER), 0) + 1 >= ${maxFails}
              THEN ${lockUntilTarget}
              ELSE NULL
            END
          )
          ELSE json_object(
            'count', 1,
            'windowStart', ${now},
            'lockedUntil', CASE WHEN 1 >= ${maxFails} THEN ${lockUntilTarget} ELSE NULL END
          )
        END`,
      },
    })
    .returning({ value: settings.value })
    .get();

  return parseLoginFailureState(updated?.value) ?? { count: 1, windowStart: now, lockedUntil: null };
}

export async function recordLoginFailure(
  db: DB,
  ip: string,
  now = Date.now(),
): Promise<{ ipState: LoginFailureState; globalState: LoginFailureState } | null> {
  if (!canUseSettingsStore(db)) return null;
  const [ipState, globalState] = await Promise.all([
    incrementLoginFailureKey(db, loginFailIpKey(ip), LOGIN_IP_MAX_FAILS, now),
    incrementLoginFailureKey(db, LOGIN_FAIL_GLOBAL_KEY, LOGIN_GLOBAL_MAX_FAILS, now),
  ]);
  return { ipState, globalState };
}

export async function resetLoginFailures(db: DB, ip: string): Promise<void> {
  if (!canUseSettingsStore(db)) return;
  await db.delete(settings).where(eq(settings.key, loginFailIpKey(ip)));
}

export async function pruneExpiredLookupRateLimits(db: DB, now = Date.now()): Promise<void> {
  if (!canUseSettingsStore(db)) return;
  const expiredBefore = now - LOOKUP_WINDOW_MS;
  await db
    .delete(settings)
    .where(
      sql`${settings.key} >= ${LOOKUP_RL_PREFIX} AND ${settings.key} < 'lookup_rl;' AND json_valid(${settings.value}) = 1 AND COALESCE(CAST(json_extract(${settings.value}, '$.windowStart') AS INTEGER), 0) <= ${expiredBefore}`,
    );
}

export async function consumeLookupRateLimit(
  db: DB,
  ip: string,
  now = Date.now(),
  opts?: { prune?: boolean },
): Promise<{ allowed: boolean; count: number }> {
  if (!canUseSettingsStore(db)) return { allowed: true, count: 1 };
  const key = lookupRateLimitKey(ip);
  const initialValue = JSON.stringify({ count: 1, windowStart: now } satisfies RateLimitWindowState);

  const updated = await db
    .insert(settings)
    .values({ key, value: initialValue })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value: sql`CASE
          WHEN json_valid(${settings.value}) = 1
            AND (${now} - COALESCE(CAST(json_extract(${settings.value}, '$.windowStart') AS INTEGER), 0)) < ${LOOKUP_WINDOW_MS}
          THEN json_object(
            'count', COALESCE(CAST(json_extract(${settings.value}, '$.count') AS INTEGER), 0) + 1,
            'windowStart', COALESCE(CAST(json_extract(${settings.value}, '$.windowStart') AS INTEGER), ${now})
          )
          ELSE json_object('count', 1, 'windowStart', ${now})
        END`,
      },
    })
    .returning({ value: settings.value })
    .get();

  const state = parseRateLimitWindowState(updated?.value) ?? { count: 1, windowStart: now };
  if (opts?.prune ?? (state.count === 1 && Math.random() < 0.1)) {
    await pruneExpiredLookupRateLimits(db, now).catch(() => {});
  }
  return { allowed: state.count <= LOOKUP_MAX_REQUESTS, count: state.count };
}
