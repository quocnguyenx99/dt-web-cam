import { describe, expect, it } from "vitest";
import { computeCombinedStock, type DemandLine, findCombinedPackableOrders, type RestockQtyLine } from "./stock-logic";

const line = (orderId: number, productId: number | null, quantity: number, extra: Partial<DemandLine> = {}): DemandLine => ({
  orderId,
  productId,
  quantity,
  status: "preparing",
  cancelled: false,
  priority: orderId,
  ...extra,
});

describe("computeCombinedStock", () => {
  it("gộp nhu cầu từ mọi đơn chưa huỷ (pending, preparing, ready, delivered) và bỏ qua đơn huỷ", () => {
    const lines = [
      line(1, 1, 2, { status: "pending" }),
      line(2, 1, 3, { status: "preparing" }),
      line(3, 1, 1, { status: "ready" }),
      line(4, 1, 2, { status: "delivered" }),
      line(5, 1, 9, { cancelled: true }),
    ];
    const restocks: RestockQtyLine[] = [
      { productId: 1, quantity: 3 },
      { productId: 1, quantity: 2 },
    ];
    const res = computeCombinedStock([1, 2], 4, lines, restocks);
    expect(res.summary).toEqual({
      activeOrderCount: 4,
      totalNeed: 8,
      totalMissing: 3,
    });
    expect(res.byProduct.get(1)).toEqual({ need: 8, bought: 5, missing: 3, surplus: 0 });
    expect(res.byProduct.get(2)).toEqual({ need: 0, bought: 0, missing: 0, surplus: 0 });
  });

  it("tính đúng dư (surplus) khi đã mua lớn hơn cần mua và không làm âm Còn thiếu", () => {
    const lines = [line(1, 1, 2), line(2, 2, 5)];
    const restocks: RestockQtyLine[] = [
      { productId: 1, quantity: 6 },
      { productId: 2, quantity: 2 },
    ];
    const res = computeCombinedStock([1, 2], 2, lines, restocks);
    expect(res.byProduct.get(1)).toEqual({ need: 2, bought: 6, missing: 0, surplus: 4 });
    expect(res.byProduct.get(2)).toEqual({ need: 5, bought: 2, missing: 3, surplus: 0 });
    expect(res.summary.totalNeed).toBe(7);
    expect(res.summary.totalMissing).toBe(3);
  });

  it("loại dòng productId null (món ngoài danh mục / đã xoá) khỏi totalNeed để khớp tổng theo sản phẩm", () => {
    const lines = [line(1, 1, 2), line(2, null, 4)];
    const res = computeCombinedStock([1], 2, lines, []);
    const rowNeedSum = [...res.byProduct.values()].reduce((sum, fig) => sum + fig.need, 0);
    expect(res.summary.totalNeed).toBe(2);
    expect(res.summary.totalNeed).toBe(rowNeedSum);
    expect(res.summary.totalMissing).toBe(2);
  });

  it("vẫn cộng được tồn từ bảng stock_moves cũ (nếu có)", () => {
    const lines = [line(1, 1, 5)];
    const restocks: RestockQtyLine[] = [{ productId: 1, quantity: 2 }];
    const legacy: RestockQtyLine[] = [{ productId: 1, quantity: 2 }];
    const res = computeCombinedStock([1], 1, lines, restocks, legacy);
    expect(res.legacyMovedTotal).toBe(2);
    expect(res.byProduct.get(1)).toEqual({ need: 5, bought: 4, missing: 1, surplus: 0 });
    expect(res.summary.totalMissing).toBe(1);
  });
});

describe("findCombinedPackableOrders", () => {
  it("ưu tiên đơn xác nhận trước, bỏ qua đơn thiếu hàng nhưng vẫn nhận đơn nhỏ hơn phía sau", () => {
    const lines = [line(1, 1, 2, { priority: 1 }), line(2, 1, 3, { priority: 2 }), line(3, 1, 1, { priority: 3 })];
    const restocks: RestockQtyLine[] = [{ productId: 1, quantity: 3 }];
    expect(findCombinedPackableOrders(lines, restocks)).toEqual([1, 3]);
  });

  it("trừ phần hàng đã giữ cho đơn Đã đủ hàng và Đã giao", () => {
    const lines = [line(1, 1, 2, { status: "ready" }), line(2, 1, 1, { status: "delivered" }), line(3, 1, 2, { status: "preparing" })];
    const restocks: RestockQtyLine[] = [{ productId: 1, quantity: 4 }];
    expect(findCombinedPackableOrders(lines, restocks)).toEqual([]);
  });
});
