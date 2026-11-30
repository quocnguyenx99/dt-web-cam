import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { campaigns, products, restockBatches, stockMoves } from "../db/schema";
import type { AppEnv } from "../types";
import { campaignRoutes } from "./campaigns";

function makeCampaignApp(mockDb: unknown, r2Delete = vi.fn().mockResolvedValue(undefined)) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", mockDb as never);
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/campaigns", campaignRoutes);
  return { app, r2Delete };
}

describe("campaignRoutes DELETE /:id (B1)", () => {
  it("xoá restockBatches và stockMoves trước khi xoá products và campaigns trong cùng db.batch", async () => {
    const deleteCalls: unknown[] = [];
    const batchMock = vi.fn().mockResolvedValue([]);

    const mockDb = {
      select: vi
        .fn()
        // 1. orders count = 0
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ n: 0 }]),
          }),
        })
        // 2. current campaign
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({ id: 5, pickupImageKey: null }),
            }),
          }),
        })
        // 3. findCampaignPickupPhotos
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      delete: vi.fn((table: unknown) => {
        deleteCalls.push(table);
        return {
          where: vi.fn().mockReturnValue({ table }),
        };
      }),
      batch: batchMock,
    };

    const { app } = makeCampaignApp(mockDb);
    const res = await app.request("/api/campaigns/5", { method: "DELETE" }, { IMAGES: { delete: vi.fn() } } as never);

    expect(res.status).toBe(200);
    expect(batchMock).toHaveBeenCalledTimes(1);
    const batchArg = batchMock.mock.calls[0][0] as { table: unknown }[];
    expect(batchArg.map((x) => x.table)).toEqual([restockBatches, stockMoves, products, campaigns]);
    expect(deleteCalls).toEqual([restockBatches, stockMoves, products, campaigns]);
  });
});
