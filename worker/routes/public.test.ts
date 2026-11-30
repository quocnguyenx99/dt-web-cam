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

  it("POST /api/public/orders hậu kiểm với beforeOrderId để chỉ đơn đến sau bị huỷ khi đặt đồng thời", async () => {
    const batchMock = vi.fn().mockResolvedValue([]);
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
      insert: vi.fn().mockReturnValue({ values: vi.fn().mockReturnValue({}) }),
      update: vi.fn().mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({}) }) }),
      batch: batchMock,
    };

    const usageSpy = vi
      .spyOn(dbLib, "getAccountCampaignUsage")
      // pre-insert check sees 0 prior orders (both concurrent requests pass this)
      .mockResolvedValueOnce({ quantity: 0, value: 0, hasBox: false, orderCount: 0 })
      // post-insert check for order #102 sees earlier concurrent order #101 (4 items) -> exceeds limit 5
      .mockResolvedValueOnce({ quantity: 4, value: 400_000, hasBox: false, orderCount: 1 });

    vi.spyOn(dbLib, "insertOrderWithNumber").mockResolvedValueOnce({
      id: 102,
      code: 28,
      accessKey: "key102",
    } as never);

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
    // Batch 1 inserts order items + create event; Batch 2 cancels order 102 + records auto_cancel_limit event
    expect(batchMock).toHaveBeenCalledTimes(2);
  });
});
