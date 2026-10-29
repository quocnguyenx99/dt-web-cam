import { describe, expect, it } from "vitest";
import { normalizeName } from "./normalize";
import { calcFee, calcTotals } from "./pricing";

describe("normalizeName", () => {
  it("bỏ dấu, chữ thường, gộp khoảng trắng", () => {
    expect(normalizeName("  Linh   Nguyễn ")).toBe("linh nguyen");
    expect(normalizeName("ĐẶNG Thị Hồng")).toBe("dang thi hong");
    expect(normalizeName("linh nguyen")).toBe(normalizeName("Linh Nguyễn"));
  });
  it("giữ hậu tố phân biệt", () => {
    expect(normalizeName("Linh Nguyễn (Zalo)")).toBe("linh nguyen (zalo)");
    expect(normalizeName("Linh Nguyễn (Zalo)")).not.toBe(normalizeName("Linh Nguyễn"));
  });
});

describe("pricing", () => {
  it("phí theo món nhân tổng số lượng", () => {
    expect(calcFee("per_item", 5000, 3)).toBe(15000);
  });
  it("phí theo đơn cố định", () => {
    expect(calcFee("per_order", 20000, 7)).toBe(20000);
  });
  it("phí 0 thì không tính", () => {
    expect(calcFee("per_order", 0, 7)).toBe(0);
  });
  it("tổng tiền = tiền hàng + phí", () => {
    const t = calcTotals(
      [
        { unitPrice: 100000, quantity: 2 },
        { unitPrice: 50000, quantity: 1 },
      ],
      "per_item",
      10000,
    );
    expect(t).toEqual({ subtotal: 250000, quantity: 3, feeAmount: 30000, total: 280000 });
  });
});
