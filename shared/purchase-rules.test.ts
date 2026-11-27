import { describe, expect, it } from "vitest";
import {
  type AccountPurchaseUsage,
  EMPTY_PURCHASE_USAGE,
  evaluatePurchaseRules,
  PURCHASE_LIMITS,
  usageFromPublicQuota,
} from "./purchase-rules";

describe("purchase rules", () => {
  it("hằng số giới hạn tập trung đúng cấu hình", () => {
    expect(PURCHASE_LIMITS.normal).toEqual({ maxQuantity: 5, maxValue: 800_000 });
    expect(PURCHASE_LIMITS.withBox).toEqual({ maxQuantity: 3, maxValue: 1_600_000 });
  });

  describe("giới hạn thường (không có Box thẻ)", () => {
    it("cho phép đúng biên 5 món và đúng 800.000đ", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 4, unitPrice: 150_000, kind: "merch" },
        { quantity: 1, unitPrice: 200_000, kind: "pack" },
      ]);
      expect(r.ok).toBe(true);
      expect(r.hasBox).toBe(false);
      expect(r.totalQuantity).toBe(5);
      expect(r.totalValue).toBe(800_000);
      expect(r.message).toBeNull();
    });

    it("từ chối khi vượt số lượng (6 món) dù tổng tiền <= 800.000đ", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 6, unitPrice: 100_000, kind: "merch" },
      ]);
      expect(r.ok).toBe(false);
      expect(r.exceededQuantity).toBe(true);
      expect(r.exceededValue).toBe(false);
      expect(r.message).toBe(
        "Mỗi tài khoản Threads chỉ được mua tối đa 5 món, tổng tiền tối đa 800k (hiện chọn 6 món, 600.000đ).",
      );
    });

    it("từ chối khi vượt giá trị (800.001đ) dù số lượng <= 5 (tính trước khuyến mãi)", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 4, unitPrice: 200_001, kind: "merch" },
      ]);
      // 4 món * 200.001 = 800.004đ (sau giảm 20k là 780.004đ nhưng rule tính trước khuyến mãi!)
      expect(r.ok).toBe(false);
      expect(r.exceededQuantity).toBe(false);
      expect(r.exceededValue).toBe(true);
      expect(r.message).toContain("tổng tiền tối đa 800k");
      expect(r.message).toContain("hiện chọn 4 món, 800.004đ");
    });
  });

  describe("giới hạn khi có Box thẻ", () => {
    it("cho phép đúng biên 3 món (1 box + 2 món khác) và đúng 1.600.000đ", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 1, unitPrice: 1_200_000, kind: "box" },
        { quantity: 2, unitPrice: 200_000, kind: "merch" },
      ]);
      expect(r.ok).toBe(true);
      expect(r.hasBox).toBe(true);
      expect(r.totalQuantity).toBe(3);
      expect(r.totalValue).toBe(1_600_000);
    });

    it("Box tính là 1 món; 1 box + 3 món khác = 4 món → bị chặn (tối đa 3 món)", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 1, unitPrice: 1_200_000, kind: "box" },
        { quantity: 3, unitPrice: 120_000, kind: "pack" },
      ]);
      expect(r.ok).toBe(false);
      expect(r.hasBox).toBe(true);
      expect(r.exceededQuantity).toBe(true);
      expect(r.exceededValue).toBe(false);
      expect(r.message).toBe(
        "Đơn có Box thẻ chỉ được tối đa 3 món, tổng tiền tối đa 1,6 triệu (hiện chọn 4 món, 1.560.000đ).",
      );
    });

    it("từ chối khi có box và tổng vượt 1.600.000đ", () => {
      const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
        { quantity: 1, unitPrice: 1_200_000, kind: "box" },
        { quantity: 1, unitPrice: 400_001, kind: "merch" },
      ]);
      expect(r.ok).toBe(false);
      expect(r.exceededQuantity).toBe(false);
      expect(r.exceededValue).toBe(true);
      expect(r.message).toContain("tổng tiền tối đa 1,6 triệu");
      expect(r.message).toContain("hiện chọn 2 món, 1.600.001đ");
    });
  });

  describe("cộng dồn nhiều đơn của cùng 1 tài khoản", () => {
    it("cộng dồn nhiều đơn hợp lệ tới đúng giới hạn 5 món / 800.000đ", () => {
      const existing: AccountPurchaseUsage = { quantity: 3, value: 500_000, hasBox: false, orderCount: 2 };
      const r = evaluatePurchaseRules(
        existing,
        [{ quantity: 2, unitPrice: 150_000, kind: "merch" }],
        "@raspberry",
      );
      expect(r.ok).toBe(true);
      expect(r.totalQuantity).toBe(5);
      expect(r.totalValue).toBe(800_000);
    });

    it("chặn đơn thứ 2 vượt giới hạn và báo ngắn gọn kêu xem lại Rule mua hàng", () => {
      const existing: AccountPurchaseUsage = { quantity: 4, value: 650_000, hasBox: false, orderCount: 2 };
      const r = evaluatePurchaseRules(
        existing,
        [{ quantity: 2, unitPrice: 100_000, kind: "merch" }],
        "@x",
      );
      expect(r.ok).toBe(false);
      expect(r.remainingQuantity).toBe(1);
      expect(r.remainingValue).toBe(150_000);
      expect(r.message).toBe(
        "Đơn này chưa đúng rule mua hàng của tài khoản @x. Bạn xem lại Rule mua hàng ở trên giúp shop nhé.",
      );

      const unnamed = evaluatePurchaseRules(existing, [{ quantity: 2, unitPrice: 100_000, kind: "merch" }]);
      expect(unnamed.ok).toBe(false);
      expect(unnamed.message).toBe(
        "Đơn này chưa đúng rule mua hàng của tài khoản này. Bạn xem lại Rule mua hàng ở trên giúp shop nhé.",
      );
    });

    it("đơn trước đã đặt Box thẻ → đơn sau áp dụng rule Box (tối đa 3 món, 1.600.000đ)", () => {
      const existing: AccountPurchaseUsage = { quantity: 1, value: 1_200_000, hasBox: true, orderCount: 1 };
      const okOrder = evaluatePurchaseRules(existing, [{ quantity: 2, unitPrice: 200_000, kind: "merch" }], "@fan");
      expect(okOrder.ok).toBe(true);

      const overQty = evaluatePurchaseRules(existing, [{ quantity: 3, unitPrice: 120_000, kind: "pack" }], "@fan");
      expect(overQty.ok).toBe(false);
      expect(overQty.hasBox).toBe(true);
      expect(overQty.limits).toEqual(PURCHASE_LIMITS.withBox);
      expect(overQty.remainingQuantity).toBe(2);
      expect(overQty.remainingValue).toBe(400_000);
      expect(overQty.message).toBe(
        "Đơn này chưa đúng rule mua hàng của tài khoản @fan. Bạn xem lại Rule mua hàng ở trên giúp shop nhé.",
      );
    });

    it("đơn trước đã đặt 3 món thường → đơn sau thêm Box thẻ sẽ vượt 3 món nên bị chặn", () => {
      const existing: AccountPurchaseUsage = { quantity: 3, value: 360_000, hasBox: false, orderCount: 1 };
      const r = evaluatePurchaseRules(existing, [{ quantity: 1, unitPrice: 1_200_000, kind: "box" }], "@fan");
      expect(r.ok).toBe(false);
      expect(r.hasBox).toBe(true);
      expect(r.exceededQuantity).toBe(true);
      expect(r.message).toBe(
        "Đơn này chưa đúng rule mua hàng của tài khoản @fan. Bạn xem lại Rule mua hàng ở trên giúp shop nhé.",
      );
    });

    it("bỏ qua đơn đã huỷ: tài khoản chỉ có đơn huỷ được coi là usage rỗng (0 món, 0đ)", () => {
      // Giả lập tập đơn gồm 1 đơn đã huỷ (5 món, 800k) và 1 đơn đang mở (2 món, 240k)
      const orders = [
        { cancelledAt: 123456, quantity: 5, value: 800_000, hasBox: false },
        { cancelledAt: null, quantity: 2, value: 240_000, hasBox: false },
      ];
      const activeOnly = orders.filter((o) => o.cancelledAt === null);
      const usage: AccountPurchaseUsage = {
        quantity: activeOnly.reduce((s, o) => s + o.quantity, 0),
        value: activeOnly.reduce((s, o) => s + o.value, 0),
        hasBox: activeOnly.some((o) => o.hasBox),
        orderCount: activeOnly.length,
      };
      const r = evaluatePurchaseRules(usage, [{ quantity: 3, unitPrice: 120_000, kind: "pack" }], "@fan");
      expect(r.ok).toBe(true);
      expect(r.totalQuantity).toBe(5);
      expect(r.totalValue).toBe(600_000);
    });
  });

  describe("usageFromPublicQuota", () => {
    it("infers normal mode and unused state when remaining === max", () => {
      expect(
        usageFromPublicQuota({ maxQuantity: 5, maxValue: 800_000, remainingQuantity: 5, remainingValue: 800_000 }),
      ).toEqual({ quantity: 0, value: 0, hasBox: false, orderCount: 0 });
    });

    it("infers used amount and normal mode when remaining < max", () => {
      expect(
        usageFromPublicQuota({ maxQuantity: 5, maxValue: 800_000, remainingQuantity: 1, remainingValue: 320_000 }),
      ).toEqual({ quantity: 4, value: 480_000, hasBox: false, orderCount: 1 });
    });

    it("infers box mode from box max values (3 / 1.6M)", () => {
      const usage = usageFromPublicQuota({
        maxQuantity: 3,
        maxValue: 1_600_000,
        remainingQuantity: 2,
        remainingValue: 400_000,
      });
      expect(usage).toEqual({ quantity: 1, value: 1_200_000, hasBox: true, orderCount: 1 });
      const check = evaluatePurchaseRules(usage, [{ quantity: 3, unitPrice: 100_000, kind: "merch" }], "@fan");
      expect(check.ok).toBe(false);
      expect(check.hasBox).toBe(true);
    });
  });
});
