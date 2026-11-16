import { describe, expect, it } from "vitest";
import { computeStock, type DemandLine, findPackableOrders, type MoveLine } from "./stock-logic";

const line = (orderId: number, productId: number, quantity: number, extra: Partial<DemandLine> = {}): DemandLine => ({
  orderId,
  productId,
  quantity,
  fulfillment: "concert",
  status: "preparing",
  cancelled: false,
  priority: orderId,
  ...extra,
});

describe("computeStock", () => {
  it("tách nhu cầu theo nơi: đơn concert tính Tại concert, đơn SG tính Kho", () => {
    const lines = [line(1, 1, 2), line(2, 1, 3, { fulfillment: "sg_pickup" }), line(3, 1, 1, { fulfillment: "sg_ship" })];
    const moves: MoveLine[] = [{ productId: 1, location: "warehouse", quantity: 10 }];
    const r = computeStock([1], lines, moves).get(1)!;
    expect(r.concert).toMatchObject({ need: 2, bought: 0, toBuy: 2, surplus: 0 });
    expect(r.warehouse).toMatchObject({ need: 4, bought: 10, toBuy: 0, surplus: 6 });
  });

  it("đơn chờ xác nhận và đơn huỷ không tính vào Cần", () => {
    const lines = [line(1, 1, 2, { status: "pending" }), line(2, 1, 5, { cancelled: true }), line(3, 1, 1)];
    const r = computeStock([1], lines, []).get(1)!.concert;
    expect(r).toMatchObject({ pending: 2, need: 1, toBuy: 1 });
  });

  it("đơn đã giao vẫn tính vào Cần, Còn phải trả trừ phần đã giao", () => {
    const lines = [line(1, 1, 2, { status: "delivered" }), line(2, 1, 3, { status: "ready" })];
    const moves: MoveLine[] = [{ productId: 1, location: "concert", quantity: 4 }];
    const r = computeStock([1], lines, moves).get(1)!.concert;
    expect(r).toMatchObject({ need: 5, bought: 4, toBuy: 1, delivered: 2, remaining: 3 });
  });

  it("chuyển hàng: kho −2, concert +2", () => {
    const moves: MoveLine[] = [
      { productId: 1, location: "warehouse", quantity: 5 },
      { productId: 1, location: "warehouse", quantity: -2 },
      { productId: 1, location: "concert", quantity: 2 },
    ];
    const r = computeStock([1], [], moves).get(1)!;
    expect(r.warehouse.bought).toBe(3);
    expect(r.concert.bought).toBe(2);
  });
});

describe("findPackableOrders", () => {
  it("ưu tiên đơn xác nhận trước, bỏ qua đơn không đủ hàng nhưng vẫn xét đơn sau", () => {
    const lines = [line(1, 1, 2, { priority: 1 }), line(2, 1, 3, { priority: 2 }), line(3, 1, 1, { priority: 3 })];
    const moves: MoveLine[] = [{ productId: 1, location: "concert", quantity: 3 }];
    expect(findPackableOrders(lines, moves)).toEqual([1, 3]);
  });

  it("hàng đã giữ cho đơn Đã đủ hàng / đã giao không được tính lại", () => {
    const lines = [line(1, 1, 2, { status: "ready" }), line(2, 1, 2)];
    const moves: MoveLine[] = [{ productId: 1, location: "concert", quantity: 3 }];
    expect(findPackableOrders(lines, moves)).toEqual([]);
  });

  it("đơn nhiều món cần đủ tất cả, và lấy đúng nơi theo hình thức nhận", () => {
    const lines = [line(1, 1, 1, { fulfillment: "sg_pickup" }), line(1, 2, 1, { fulfillment: "sg_pickup" })];
    const atConcert: MoveLine[] = [
      { productId: 1, location: "concert", quantity: 5 },
      { productId: 2, location: "concert", quantity: 5 },
    ];
    expect(findPackableOrders(lines, atConcert)).toEqual([]);
    const inWarehouse: MoveLine[] = [
      { productId: 1, location: "warehouse", quantity: 1 },
      { productId: 2, location: "warehouse", quantity: 1 },
    ];
    expect(findPackableOrders(lines, inWarehouse)).toEqual([1]);
  });
});
