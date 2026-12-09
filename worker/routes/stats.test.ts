import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../types";
import { buildStatsFilter, resolveStatsFulfillments, statsRoutes } from "./stats";

describe("resolveStatsFulfillments", () => {
  it("trả về null cho Tất cả hoặc giá trị không hợp lệ", () => {
    expect(resolveStatsFulfillments(undefined)).toBeNull();
    expect(resolveStatsFulfillments(null)).toBeNull();
    expect(resolveStatsFulfillments("all")).toBeNull();
    expect(resolveStatsFulfillments("unknown")).toBeNull();
  });

  it("lọc đúng Concert Day 3 và Concert Day 4", () => {
    expect(resolveStatsFulfillments("concert_day3")).toEqual(["concert_day3"]);
    expect(resolveStatsFulfillments("concert_day4")).toEqual(["concert_day4"]);
  });

  it("gộp sg_pickup và sg_ship cho Sài Gòn", () => {
    expect(resolveStatsFulfillments("sg")).toEqual(["sg_1012", "sg_1112", "sg_1212", "sg_1312", "sg_pickup", "sg_ship"]);
  });
});

describe("buildStatsFilter & GET /api/stats", () => {
  it("tạo điều kiện SQL khi lọc campaign + location và chỉ lọc campaign khi all", () => {
    expect(buildStatsFilter(3, "all")).toBeDefined();
    expect(buildStatsFilter(3, "concert_day3")).toBeDefined();
    expect(buildStatsFilter(3, "sg")).toBeDefined();
    expect(buildStatsFilter(null, "all")).toBeUndefined();
  });

  it("trả về dữ liệu thống kê dạng số cho endpoint /api/stats", async () => {
    const whereSpy = vi.fn().mockReturnValue({
      get: vi.fn().mockResolvedValue({
        orderCount: 4,
        pending: 1,
        preparing: 2,
        ready: 1,
        delivered: 0,
        cancelled: 0,
        subtotal: 2900000,
        feeAmount: 0,
        discountAmount: 20000,
        shippingFee: 0,
        total: 2880000,
        paidCash: 790000,
        paidTransfer: 0,
        unpaid: 2090000,
        unpaidCount: 3,
      }),
    });
    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: whereSpy,
        }),
      }),
    };

    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("db", mockDb as never);
      await next();
    });
    app.route("/api/stats", statsRoutes);

    const res = await app.request("/api/stats?campaignId=3&where=sg");
    expect(res.status).toBe(200);
    expect(whereSpy).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body).toEqual({
      orderCount: 4,
      byStatus: { pending: 1, preparing: 2, ready: 1, delivered: 0 },
      cancelled: 0,
      subtotal: 2900000,
      feeAmount: 0,
      discountAmount: 20000,
      shippingFee: 0,
      total: 2880000,
      paidCash: 790000,
      paidTransfer: 0,
      unpaid: 2090000,
      unpaidCount: 3,
    });
  });
});
