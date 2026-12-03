/// <reference types="node" />
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../index";
import { createDb } from "./db";
import {
  checkLoginLockout,
  consumeLookupRateLimit,
  LOGIN_GLOBAL_MAX_FAILS,
  LOGIN_IP_MAX_FAILS,
  LOGIN_LOCK_MS,
  LOGIN_LOCKED_MESSAGE,
  LOOKUP_MAX_REQUESTS,
  LOOKUP_WINDOW_MS,
  lookupRateLimitKey,
  recordLoginFailure,
  resetLoginFailures,
} from "./rate-limit";

beforeAll(() => {
  // Node WebCrypto chưa có subtle.timingSafeEqual như Cloudflare Workers runtime
  const subtle = crypto.subtle as unknown as {
    timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual !== "function") {
    subtle.timingSafeEqual = (a, b) => {
      const bufA = ArrayBuffer.isView(a) ? Buffer.from(a.buffer, a.byteOffset, a.byteLength) : Buffer.from(a);
      const bufB = ArrayBuffer.isView(b) ? Buffer.from(b.buffer, b.byteOffset, b.byteLength) : Buffer.from(b);
      return bufA.length === bufB.length && nodeCrypto.timingSafeEqual(bufA, bufB);
    };
  }
});

function createInMemoryD1() {
  const sqlite = new DatabaseSync(":memory:");
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of sqlFiles) {
    const raw = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    for (const stmt of raw.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
  }

  const runStatement = (sqlText: string, params: unknown[]) => {
    const normalized = params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p ?? null)) as (
      | string
      | number
      | bigint
      | Uint8Array
      | null
    )[];
    const stmt = sqlite.prepare(sqlText);
    const trimmed = sqlText.trimStart().toUpperCase();
    const returnsRows = trimmed.startsWith("SELECT") || /\bRETURNING\b/i.test(sqlText);
    if (returnsRows) {
      return stmt.all(...normalized) as Record<string, unknown>[];
    }
    stmt.run(...normalized);
    return [] as Record<string, unknown>[];
  };

  const makeBound = (sqlText: string, params: unknown[]) => ({
    _sql: sqlText,
    _params: params,
    async all() {
      return { results: runStatement(sqlText, params), success: true, meta: {} };
    },
    async first() {
      return runStatement(sqlText, params)[0] ?? null;
    },
    async run() {
      return { results: runStatement(sqlText, params), success: true, meta: {} };
    },
    async raw() {
      return runStatement(sqlText, params).map((row) => Object.values(row));
    },
  });

  const d1 = {
    prepare(sqlText: string) {
      const unbound = makeBound(sqlText, []);
      return {
        ...unbound,
        bind(...params: unknown[]) {
          return makeBound(sqlText, params);
        },
      };
    },
    async batch(statements: ReturnType<typeof makeBound>[]) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const out = statements.map((s) => ({
          results: runStatement(s._sql, s._params),
          success: true,
          meta: {},
        }));
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };

  return { sqlite, d1: d1 as unknown as D1Database };
}

function makeEnv(d1: D1Database) {
  const allowLimiter = { limit: vi.fn(async () => ({ success: true })) };
  return {
    ADMIN_PASSWORD: "correct-secret-password",
    SESSION_SECRET: "test-session-secret-32-chars-minimum",
    IMAGES: { get: async () => null },
    DB: d1,
    LOGIN_LIMITER: allowLimiter,
    LOOKUP_LIMITER: allowLimiter,
    ORDER_LIMITER: allowLimiter,
    USAGE_LIMITER: allowLimiter,
  } as unknown as Env;
}

describe("D1 rate limiter & login lockout (SEC-02)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("khoá IP sau 5 lần sai trong 15 phút và mở lại sau 15 phút hoặc khi reset", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const t0 = 1_764_500_000_000;

    for (let i = 1; i < LOGIN_IP_MAX_FAILS; i++) {
      await recordLoginFailure(db, "1.2.3.4", t0 + i * 1000);
      expect(await checkLoginLockout(db, "1.2.3.4", t0 + i * 1000)).toEqual({ locked: false });
    }

    // Lần thứ 5 đạt ngưỡng khoá
    const fifth = await recordLoginFailure(db, "1.2.3.4", t0 + 5000);
    expect(fifth?.ipState.count).toBe(5);
    expect(fifth?.ipState.lockedUntil).toBe(t0 + 5000 + LOGIN_LOCK_MS);
    expect(await checkLoginLockout(db, "1.2.3.4", t0 + 60_000)).toEqual({ locked: true });
    // IP khác chưa bị khoá
    expect(await checkLoginLockout(db, "9.9.9.9", t0 + 60_000)).toEqual({ locked: false });

    // Hết 15 phút thì hết khoá
    expect(await checkLoginLockout(db, "1.2.3.4", t0 + 5000 + LOGIN_LOCK_MS)).toEqual({ locked: false });

    // Reset xoá bộ đếm của IP
    await resetLoginFailures(db, "1.2.3.4");
    const afterReset = await recordLoginFailure(db, "1.2.3.4", t0 + 5000 + LOGIN_LOCK_MS + 1000);
    expect(afterReset?.ipState.count).toBe(1);
    expect(afterReset?.ipState.lockedUntil).toBeNull();
  });

  it("khoá toàn hệ thống 15 phút khi tổng số lần sai vượt 50 lần từ nhiều IP", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const t0 = 1_764_500_000_000;

    for (let i = 1; i <= LOGIN_GLOBAL_MAX_FAILS; i++) {
      await recordLoginFailure(db, `10.0.0.${i}`, t0 + i * 100);
    }

    // Ngay cả IP hoàn toàn mới cũng bị khoá
    expect(await checkLoginLockout(db, "203.0.113.99", t0 + 10_000)).toEqual({ locked: true });
    // Sau 15 phút hết khoá toàn cục
    expect(await checkLoginLockout(db, "203.0.113.99", t0 + LOGIN_GLOBAL_MAX_FAILS * 100 + LOGIN_LOCK_MS)).toEqual({
      locked: false,
    });
  });

  it("consumeLookupRateLimit cho phép 20 lần/phút mỗi IP, chặn lần thứ 21 và mở lại sau 60 giây", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const t0 = 1_764_500_000_000;

    for (let i = 1; i <= LOOKUP_MAX_REQUESTS; i++) {
      const res = await consumeLookupRateLimit(db, "198.51.100.1", t0 + i * 100);
      expect(res).toEqual({ allowed: true, count: i });
    }

    const blocked = await consumeLookupRateLimit(db, "198.51.100.1", t0 + 5_000);
    expect(blocked).toEqual({ allowed: false, count: 21 });

    // IP khác vẫn tra cứu bình thường
    expect(await consumeLookupRateLimit(db, "198.51.100.2", t0 + 5_000)).toEqual({ allowed: true, count: 1 });

    // Qua cửa sổ 60s lại reset về 1
    expect(await consumeLookupRateLimit(db, "198.51.100.1", t0 + LOOKUP_WINDOW_MS + 200)).toEqual({
      allowed: true,
      count: 1,
    });
  });

  it("consumeLookupRateLimit dọn các key lookup_rl:* hết hạn mà vẫn giữ key còn hạn và settings khác", async () => {
    const { sqlite, d1 } = createInMemoryD1();
    const db = createDb(d1);
    const t0 = 1_764_500_000_000;

    sqlite
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
      .run("app", JSON.stringify({ shopName: "Pick merch" }));
    sqlite
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
      .run("login_fail:1.2.3.4", JSON.stringify({ count: 2, windowStart: t0 - 120_000, lockedUntil: null }));
    sqlite
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
      .run(lookupRateLimitKey("198.51.100.10"), JSON.stringify({ count: 3, windowStart: t0 - LOOKUP_WINDOW_MS }));
    sqlite
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
      .run(lookupRateLimitKey("198.51.100.11"), JSON.stringify({ count: 2, windowStart: t0 - 10_000 }));

    await consumeLookupRateLimit(db, "198.51.100.12", t0, { prune: true });

    const remainingKeys = (sqlite.prepare("SELECT key FROM settings ORDER BY key ASC").all() as { key: string }[]).map(
      (r) => r.key,
    );
    expect(remainingKeys).toEqual([
      "app",
      "login_fail:1.2.3.4",
      lookupRateLimitKey("198.51.100.11"),
      lookupRateLimitKey("198.51.100.12"),
    ]);
  });

  it("POST /api/auth/login: 5 lần sai -> lần 6 trả 429 (kể cả mật khẩu đúng); login đúng trước khi khoá sẽ reset bộ đếm", async () => {
    const { d1 } = createInMemoryD1();
    const env = makeEnv(d1);

    // 4 lần sai -> 401
    for (let i = 0; i < 4; i++) {
      const res = await app.request(
        "/api/auth/login",
        {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" },
          body: JSON.stringify({ password: "wrong" }),
        },
        env,
      );
      expect(res.status).toBe(401);
    }

    // Đăng nhập đúng ở lần thứ 5 -> 200 và reset bộ đếm của IP
    const okRes = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" },
        body: JSON.stringify({ password: "correct-secret-password" }),
      },
      env,
    );
    expect(okRes.status).toBe(200);

    // Bây giờ sai đủ 5 lần -> đều 401
    for (let i = 0; i < 5; i++) {
      const res = await app.request(
        "/api/auth/login",
        {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" },
          body: JSON.stringify({ password: "wrong" }),
        },
        env,
      );
      expect(res.status).toBe(401);
    }

    // Lần 6 bị khoá cứng 429 kể cả dùng mật khẩu đúng
    const sixth = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" },
        body: JSON.stringify({ password: "correct-secret-password" }),
      },
      env,
    );
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toEqual({ error: LOGIN_LOCKED_MESSAGE });
  });

  it("trả 400 cho malformed JSON body trên /api/auth/login và không 500 khi x-actor sai mã hoá", async () => {
    const { d1 } = createInMemoryD1();
    const env = makeEnv(d1);

    const badJson = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-actor": "%E0%A4%A" },
        body: "{bad json",
      },
      env,
    );
    expect(badJson.status).toBe(400);

    const badActorOnPublic = await app.request(
      "/api/public/shop",
      { headers: { "x-actor": "%E0%A4%A" } },
      env,
    );
    expect(badActorOnPublic.status).toBe(200);
  });

  it("POST /api/public/lookup kiểm tra LOOKUP_LIMITER trước khi ghi D1 và trả 429 khi bị chặn ở edge", async () => {
    const { sqlite, d1 } = createInMemoryD1();
    const prepareSpy = vi.spyOn(d1, "prepare");
    const env = makeEnv(d1);
    (env.LOOKUP_LIMITER.limit as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false });

    const res = await app.request(
      "/api/public/lookup",
      {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.77" },
        body: JSON.stringify({ name: "@nobody" }),
      },
      env,
    );

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại" });
    expect(prepareSpy).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT count(*) AS n FROM settings").get()).toEqual({ n: 0 });
  });

  it("POST /api/public/lookup bị chặn 429 ở request thứ 21 trong 1 phút từ cùng IP", async () => {
    const { d1 } = createInMemoryD1();
    const env = makeEnv(d1);

    for (let i = 0; i < LOOKUP_MAX_REQUESTS; i++) {
      const res = await app.request(
        "/api/public/lookup",
        {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" },
          body: JSON.stringify({ name: "@nobody" }),
        },
        env,
      );
      expect(res.status).toBe(404);
    }

    const res21 = await app.request(
      "/api/public/lookup",
      {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" },
        body: JSON.stringify({ name: "@nobody" }),
      },
      env,
    );
    expect(res21.status).toBe(429);
  });
});
