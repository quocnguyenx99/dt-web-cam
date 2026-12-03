/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { Customer, CustomerWithOpenOrders } from "../../shared/types";
import { createDb } from "../lib/db";
import type { AppEnv } from "../types";
import { customerRoutes } from "./customers";

const D1_MAX_BOUND_PARAMS = 100;

function createInMemoryD1WithParamLimit() {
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
    if (params.length > D1_MAX_BOUND_PARAMS) {
      throw new Error(`D1_ERROR: too many SQL variables (${params.length} > ${D1_MAX_BOUND_PARAMS})`);
    }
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

function makeCustomersTestApp(d1: D1Database) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", createDb(d1));
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/customers", customerRoutes);
  return app;
}

describe("GET /api/customers với >= 120 khách và giới hạn 100 biến bind của D1", () => {
  it("trả 200 khi danh sách >= 120 khách (empty q và có q) kèm đúng openOrders và orderCount", async () => {
    const { sqlite, d1 } = createInMemoryD1WithParamLimit();
    try {
      sqlite.exec(`INSERT INTO campaigns (id, name, is_open) VALUES (1, 'Campaign 120', 1);`);

      const insertCustomer = sqlite.prepare(
        "INSERT INTO customers (id, social_name, name_normalized, platform, created_at) VALUES (?, ?, ?, 'threads', ?)",
      );
      const insertOrder = sqlite.prepare(
        `INSERT INTO orders (id, code, access_key, campaign_id, customer_id, status, cancelled_at, fulfillment, subtotal, total, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, 'sg_pickup', 100000, 100000, ?, ?)`,
      );

      const totalCustomers = 125;
      const baseTime = 1_764_000_000_000;
      for (let i = 1; i <= totalCustomers; i++) {
        const handle = `fan_${String(i).padStart(3, "0")}`;
        insertCustomer.run(i, `@${handle}`, handle, baseTime + i * 1000);
      }

      // Khách #125 (nằm ở chunk đầu khi sort DESC): 2 đơn mở + 1 đơn đã giao
      insertOrder.run(1, 1, "k1", 125, "pending", null, baseTime + 10_000, baseTime + 10_000);
      insertOrder.run(2, 2, "k2", 125, "preparing", null, baseTime + 20_000, baseTime + 20_000);
      insertOrder.run(3, 3, "k3", 125, "delivered", null, baseTime + 30_000, baseTime + 30_000);

      // Khách #30 (nằm ở chunk thứ hai khi lấy top 100 DESC: 125..26): 1 đơn mở + 1 đơn đã huỷ
      insertOrder.run(4, 4, "k4", 30, "ready", null, baseTime + 40_000, baseTime + 40_000);
      insertOrder.run(5, 5, "k5", 30, "pending", baseTime + 50_000, baseTime + 50_000, baseTime + 50_000);

      const app = makeCustomersTestApp(d1);

      // 1. Empty q -> trả tối đa 100 khách mới nhất (từ #125 xuống #26), không vướng giới hạn 100 biến bind
      const resAll = await app.request("/api/customers", { method: "GET" });
      expect(resAll.status).toBe(200);
      const listAll = (await resAll.json()) as CustomerWithOpenOrders[];
      expect(listAll).toHaveLength(100);
      expect(listAll[0].socialName).toBe("@fan_125");
      expect(listAll[0].orderCount).toBe(3);
      expect(listAll[0].openOrders.map((o) => o.code)).toEqual([2, 1]);

      const fan30 = listAll.find((c) => c.socialName === "@fan_030");
      expect(fan30).toBeDefined();
      expect(fan30?.orderCount).toBe(2);
      expect(fan30?.openOrders.map((o) => o.code)).toEqual([4]);

      // 2. Có q -> lọc đúng khách và kèm openOrders chính xác
      const resSearch = await app.request("/api/customers?q=fan_030", { method: "GET" });
      expect(resSearch.status).toBe(200);
      const listSearch = (await resSearch.json()) as CustomerWithOpenOrders[];
      expect(listSearch).toHaveLength(1);
      expect(listSearch[0].socialName).toBe("@fan_030");
      expect(listSearch[0].orderCount).toBe(2);
      expect(listSearch[0].openOrders.map((o) => o.code)).toEqual([4]);
    } finally {
      sqlite.close();
    }
  });
});

describe("POST & PUT /api/customers mặc định platform = threads", () => {
  it("POST /api/customers mặc định platform là 'threads' khi không truyền platform, PUT giữ nguyên platform cũ", async () => {
    const { sqlite, d1 } = createInMemoryD1WithParamLimit();
    try {
      const app = makeCustomersTestApp(d1);

      const createdRes = await app.request("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ socialName: "@new_threads_fan", note: "Tạo từ admin" }),
      });
      expect(createdRes.status).toBe(201);
      const created = (await createdRes.json()) as Customer;
      expect(created.platform).toBe("threads");

      // Khách cũ có platform khác (vd: facebook) vẫn giữ nguyên khi sửa ghi chú
      sqlite
        .prepare("INSERT INTO customers (id, social_name, name_normalized, platform, note, created_at) VALUES (99, 'Khách FB cũ', 'khachfbcu', 'facebook', 'Cũ', ?)")
        .run(1_764_000_000_000);

      const updatedRes = await app.request("/api/customers/99", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ socialName: "Khách FB cũ", platform: "facebook", note: "Đã cập nhật ghi chú" }),
      });
      expect(updatedRes.status).toBe(200);
      const updated = (await updatedRes.json()) as Customer;
      expect(updated.platform).toBe("facebook");
      expect(updated.note).toBe("Đã cập nhật ghi chú");
    } finally {
      sqlite.close();
    }
  });
});
