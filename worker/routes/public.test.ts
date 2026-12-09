/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as dbLib from "../lib/db";
import { BusinessError } from "../lib/order-logic";
import type { AppEnv } from "../types";
import { publicRoutes } from "./public";

const allowLimiter = { limit: vi.fn(async () => ({ success: true })) };

function makePublicTestApp(mockDb: unknown) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", mockDb as never);
    c.set("actor", null);
    await next();
  });
  app.route("/api/public", publicRoutes);
  app.onError((err, c) => {
    if (err instanceof BusinessError) return c.json({ error: err.message }, err.status);
    return c.json({ error: "Internal error" }, 500);
  });
  return app;
}

/** Tạo D1Database in-memory từ node:sqlite và chạy toàn bộ migrations để test batch + race condition thật. */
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

const mockEnv = {
  LOOKUP_LIMITER: allowLimiter,
  ORDER_LIMITER: allowLimiter,
  USAGE_LIMITER: allowLimiter,
};

const sampleSummary = {
  id: 10,
  code: 27,
  accessKey: "secretkey12",
  campaignId: 3,
  customerId: 5,
  socialName: "@fan_threads",
  source: "customer" as const,
  status: "preparing" as const,
  cancelledAt: null,
  fulfillment: "sg_ship" as const,
  recipientName: "Nguyễn Văn A",
  recipientPhone: "0901234582",
  recipientAddress: "12 Lê Lợi, Q.1, TP.HCM",
  shippingFee: 30000,
  customerNote: "Giao giờ hành chính",
  paymentStatus: "unpaid" as const,
  paymentMethod: null,
  paidAmount: 0,
  feeMode: "per_item" as const,
  feeRate: 0,
  feeAmount: 0,
  discountAmount: 20000,
  subtotal: 500000,
  total: 510000,
  itemCount: 4,
  noteInternal: "Ghi chú nội bộ",
  createdAt: 1_764_000_000_000,
  confirmedAt: 1_764_000_100_000,
  readyAt: null,
  deliveredAt: null,
  paidAt: null,
  updatedAt: 1_764_000_100_000,
};

beforeEach(() => {
  vi.restoreAllMocks();
  allowLimiter.limit.mockResolvedValue({ success: true });
});

describe("publicRoutes PII scoping (S2) & concurrent limit check (B2)", () => {
  it("POST /api/public/lookup chỉ trả thông tin đơn tối thiểu, không trả PII hay accessKey", async () => {
    const mockDb = {
      select: vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            get: vi.fn().mockResolvedValue({ id: 5, socialName: "@fan_threads", nameNormalized: "fan_threads" }),
          }),
        }),
      }),
    };

    vi.spyOn(dbLib, "findOrderSummaries").mockResolvedValueOnce([sampleSummary]);
    vi.spyOn(dbLib, "findOrderItems").mockResolvedValueOnce(
      new Map([
        [
          10,
          [
            {
              id: 1,
              productId: 100,
              productKind: "merch",
              name: "Áo thun",
              imageKey: "products/a.webp",
              unitPrice: 200000,
              quantity: 2,
              lineTotal: 400000,
              addedAt: 1,
            },
            {
              id: 2,
              productId: 101,
              productKind: "pack",
              name: "Card",
              imageKey: null,
              unitPrice: 50000,
              quantity: 2,
              lineTotal: 100000,
              addedAt: 1,
            },
          ],
        ],
      ]),
    );

    const app = makePublicTestApp(mockDb);
    const res = await app.request(
      "/api/public/lookup",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "@fan_threads" }),
      },
      mockEnv as never,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { socialName: string; orders: Record<string, unknown>[] };
    expect(body.socialName).toBe("@fan_threads");
    expect(body.orders).toEqual([
      {
        code: 27,
        status: "preparing",
        cancelled: false,
        createdAt: 1_764_000_000_000,
        itemCount: 4,
        itemSummary: "Áo thun ×2, Card ×2",
        total: 510000,
        paymentStatus: "unpaid",
      },
    ]);

    const order = body.orders[0];
    for (const forbidden of [
      "recipientName",
      "recipientPhoneMasked",
      "recipientAddressMasked",
      "customerNote",
      "accessKey",
      "noteInternal",
      "items",
    ]) {
      expect(order).not.toHaveProperty(forbidden);
    }
  });

  it("POST /api/public/track chỉ trả { code, accessKey } để điều hướng sang bill, không trả PII", async () => {
    vi.spyOn(dbLib, "findOrderSummaries").mockResolvedValueOnce([sampleSummary]);

    const app = makePublicTestApp({});
    const res = await app.request(
      "/api/public/track",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: 27, name: "@fan_threads" }),
      },
      mockEnv as never,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ code: 27, accessKey: "secretkey12" });
    expect(body).not.toHaveProperty("order");
  });

  it("POST /api/public/orders chèn đơn + món nguyên tử trong 1 batch và hậu kiểm với beforeOrderId", async () => {
    const batchMock = vi
      .fn()
      // Batch 1: atomic insert orders + orderItems + orderEvents
      .mockResolvedValueOnce([[{ id: 102, code: 28, accessKey: "key102" }], [], []])
      // Batch 2: cancel order 102 + auto_cancel_limit event
      .mockResolvedValueOnce([[], []]);

    const mockDb = {
      select: vi
        .fn()
        // 1. campaign
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({ id: 3, name: "ATVNCG", isOpen: true }),
            }),
          }),
        })
        // 2. products
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              { id: 10, campaignId: 3, name: "Pack", kind: "pack", variant: null, price: 100_000, imageKey: null, isActive: true, soldOut: false },
            ]),
          }),
        })
        // 3. customer
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({ id: 5, socialName: "@fan", nameNormalized: "fan" }),
            }),
          }),
        }),
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockReturnValue({}),
        }),
      }),
      update: vi.fn().mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({}) }) }),
      batch: batchMock,
    };

    const usageSpy = vi
      .spyOn(dbLib, "getAccountCampaignUsage")
      // pre-insert check sees 0 prior orders (both concurrent requests pass this)
      .mockResolvedValueOnce({ quantity: 0, value: 0, hasBox: false, orderCount: 0 })
      // post-insert check for order #102 sees earlier concurrent order #101 (2.4tr) -> + 300k vượt 2,6tr
      .mockResolvedValueOnce({ quantity: 24, value: 2_400_000, hasBox: false, orderCount: 1 });

    const app = makePublicTestApp(mockDb);
    const res = await app.request(
      "/api/public/orders",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaignId: 3,
          socialName: "@fan",
          fulfillment: "sg_pickup",
          items: [{ productId: 10, quantity: 3 }],
        }),
      },
      mockEnv as never,
    );

    expect(res.status).toBe(409);
    expect(usageSpy).toHaveBeenNthCalledWith(1, mockDb, 3, 5);
    expect(usageSpy).toHaveBeenNthCalledWith(2, mockDb, 3, 5, { beforeOrderId: 102 });
    expect(batchMock).toHaveBeenCalledTimes(2);
    // Batch đầu chứa đủ 3 câu lệnh nguyên tử: orders, orderItems, orderEvents
    expect(batchMock.mock.calls[0][0]).toHaveLength(3);
  });

  it("chạy song song 2 request POST /api/public/orders cùng tên Threads vượt giới hạn -> chỉ đơn đầu thành công (201), đơn sau tự huỷ (409)", async () => {
    const { sqlite, d1 } = createInMemoryD1();
    try {
      sqlite.exec(`
        INSERT INTO campaigns (id, name, is_open) VALUES (3, 'ATVNCG2026', 1);
        INSERT INTO products (id, campaign_id, name, kind, price, is_active, sold_out)
        VALUES (10, 3, 'Box thẻ', 'box', 500000, 1, 0);
      `);
      const db = dbLib.createDb(d1);
      const app = makePublicTestApp(db);

      // Mỗi đơn 3 box (1.500.000đ) -> 1 đơn hợp lệ (<= 2,6tr), 2 đơn gộp lại 3.000.000đ vượt giới hạn
      const makeOrderRequest = () =>
        app.request(
          "/api/public/orders",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              campaignId: 3,
              socialName: "@race_user",
              fulfillment: "sg_pickup",
              items: [{ productId: 10, quantity: 3 }],
            }),
          },
          mockEnv as never,
        );

      const [res1, res2] = await Promise.all([makeOrderRequest(), makeOrderRequest()]);
      const statuses = [res1.status, res2.status];
      expect(statuses).toEqual([201, 409]);

      const errBody = (await res2.json()) as { error: string };
      expect(errBody.error).toContain("chưa đúng rule mua hàng");

      // Kiểm tra trong DB chỉ có đúng 1 đơn còn hiệu lực (cancelled_at IS NULL) và tổng số lượng = 3
      const ordersInDb = sqlite
        .prepare("SELECT id, code, cancelled_at FROM orders ORDER BY id ASC")
        .all() as { id: number; code: number; cancelled_at: number | null }[];
      expect(ordersInDb).toHaveLength(2);
      expect(ordersInDb[0].cancelled_at).toBeNull();
      expect(ordersInDb[1].cancelled_at).not.toBeNull();

      const customer = sqlite.prepare("SELECT id FROM customers WHERE name_normalized = 'race_user'").get() as { id: number };
      const finalUsage = await dbLib.getAccountCampaignUsage(db, 3, customer.id);
      expect(finalUsage).toMatchObject({ quantity: 3, value: 1_500_000, orderCount: 1 });

      const cancelEvents = sqlite
        .prepare("SELECT order_id, action FROM order_events WHERE action = 'auto_cancel_limit'")
        .all() as { order_id: number; action: string }[];
      expect(cancelEvents).toEqual([{ order_id: ordersInDb[1].id, action: "auto_cancel_limit" }]);
    } finally {
      sqlite.close();
    }
  });

  it("ẩn sản phẩm is_active = 0 khỏi GET /api/public/campaigns/:id/products và từ chối khi khách đặt POST /api/public/orders (409)", async () => {
    const { sqlite, d1 } = createInMemoryD1();
    try {
      sqlite.exec(`
        INSERT INTO campaigns (id, name, is_open) VALUES (3, 'ATVNCG2026', 1);
        INSERT INTO products (id, campaign_id, name, kind, price, is_active, sold_out)
        VALUES
          (10, 3, 'Móc khoá mở bán', 'merch', 50000, 1, 0),
          (11, 3, 'Món ẩn trên web', 'merch', 80000, 0, 0);
      `);
      const db = dbLib.createDb(d1);
      const app = makePublicTestApp(db);

      const listRes = await app.request("/api/public/campaigns/3/products", {}, mockEnv as never);
      expect(listRes.status).toBe(200);
      const list = (await listRes.json()) as { id: number; name: string }[];
      expect(list.map((p) => p.id)).toEqual([10]);

      const orderRes = await app.request(
        "/api/public/orders",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            campaignId: 3,
            socialName: "@fan_hidden",
            fulfillment: "sg_pickup",
            items: [{ productId: 11, quantity: 1 }],
          }),
        },
        mockEnv as never,
      );
      expect(orderRes.status).toBe(409);
    } finally {
      sqlite.close();
    }
  });
});
