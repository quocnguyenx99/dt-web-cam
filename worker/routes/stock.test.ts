import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { restockBatchInputSchema, restockBatchUpdateSchema } from "../../shared/schemas";
import { BusinessError } from "../lib/order-logic";
import type { AppEnv } from "../types";
import { stockRoutes } from "./stock";

function makeTestApp(mockDb: unknown) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", mockDb as never);
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/stock", stockRoutes);
  app.onError((err, c) => {
    if (err instanceof BusinessError) return c.json({ error: err.message }, err.status);
    return c.json({ error: "Internal error" }, 500);
  });
  return app;
}

describe("restockBatch Zod schemas", () => {
  it("từ chối lần nhập rỗng, số lượng <= 0 hoặc trùng productId", () => {
    expect(restockBatchInputSchema.safeParse({ campaignId: 1, items: [] }).success).toBe(false);
    expect(
      restockBatchInputSchema.safeParse({ campaignId: 1, items: [{ productId: 10, quantity: 0 }] }).success,
    ).toBe(false);
    expect(
      restockBatchInputSchema.safeParse({
        campaignId: 1,
        items: [
          { productId: 10, quantity: 2 },
          { productId: 10, quantity: 3 },
        ],
      }).success,
    ).toBe(false);
  });

  it("chấp nhận lần nhập hợp lệ kèm ghi chú và ngày tuỳ chọn", () => {
    const parsed = restockBatchInputSchema.safeParse({
      campaignId: 3,
      note: "  Đợt nhập tối T6  ",
      createdAt: 1700000000000,
      items: [{ productId: 44, quantity: 5 }],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.note).toBe("Đợt nhập tối T6");
      expect(parsed.data.createdAt).toBe(1700000000000);
    }
    expect(
      restockBatchUpdateSchema.safeParse({
        note: "",
        items: [{ productId: 44, quantity: 3 }],
      }).success,
    ).toBe(true);
  });
});

describe("stockRoutes validation & batch endpoints", () => {
  it("POST /api/stock/batches trả 400 khi món rỗng hoặc số lượng <= 0", async () => {
    const app = makeTestApp({});
    const res = await app.request("/api/stock/batches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ campaignId: 3, items: [] }),
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/stock/batches trả 400 khi có món không thuộc đợt", async () => {
    const mockDb = {
      select: vi
        .fn()
        // 1. findCampaign -> found
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({ id: 3, name: "ATVNCG" }),
            }),
          }),
        })
        // 2. requireCampaignProducts -> empty (product not in campaign)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
    };

    const app = makeTestApp(mockDb);
    const res = await app.request("/api/stock/batches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ campaignId: 3, items: [{ productId: 999, quantity: 2 }] }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("không thuộc đợt");
  });

  it("DELETE /api/stock/batches/:id trả 404 khi không tìm thấy và 200 khi xoá được", async () => {
    const deleteWhere = vi.fn().mockResolvedValue(undefined);
    const mockDb = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue(undefined),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({ id: 12 }),
            }),
          }),
        }),
      delete: vi.fn().mockReturnValue({ where: deleteWhere }),
    };

    const app = makeTestApp(mockDb);
    const notFound = await app.request("/api/stock/batches/99", { method: "DELETE" });
    expect(notFound.status).toBe(404);

    const ok = await app.request("/api/stock/batches/12", { method: "DELETE" });
    expect(ok.status).toBe(200);
    expect(deleteWhere).toHaveBeenCalledTimes(1);
  });
});
