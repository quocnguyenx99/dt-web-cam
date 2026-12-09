import { describe, expect, it } from "vitest";
import {
  type AccountPurchaseUsage,
  EMPTY_PURCHASE_USAGE,
  PURCHASE_LIMITS,
  evaluatePurchaseRules,
  usageFromPublicQuota,
} from "./purchase-rules";

const BOX = { unitPrice: 1_280_000, kind: "box" as const };
const PACK = { unitPrice: 135_000, kind: "pack" as const };
const MERCH = { unitPrice: 500_000, kind: "merch" as const };

describe("purchase rules (Box + Pack tối đa 2.600.000đ)", () => {
  it("1 mức duy nhất 2,6tr, không giới hạn số món", () => {
    expect(PURCHASE_LIMITS.normal).toEqual({ maxQuantity: 0, maxValue: 2_600_000 });
    expect(PURCHASE_LIMITS.withBox).toEqual({ maxQuantity: 0, maxValue: 2_600_000 });
  });

  it("cho phép 2 Box (2.560.000đ)", () => {
    const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [{ ...BOX, quantity: 2 }]);
    expect(r.ok).toBe(true);
    expect(r.hasBox).toBe(true);
  });

  it("cho phép nhiều Pack miễn tổng <= 2,6tr, không chặn theo số món", () => {
    const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [{ ...PACK, quantity: 19 }]); // 2.565.000đ
    expect(r.ok).toBe(true);
    expect(r.exceededQuantity).toBe(false);
  });

  it("cho phép đúng biên 2.600.000đ", () => {
    const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [{ unitPrice: 1_300_000, kind: "box", quantity: 2 }]);
    expect(r.ok).toBe(true);
  });

  it("từ chối khi Box + Pack vượt 2,6tr", () => {
    const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
      { ...BOX, quantity: 2 },
      { ...PACK, quantity: 1 },
    ]);
    expect(r.ok).toBe(false);
    expect(r.exceededValue).toBe(true);
    expect(r.message).toContain("2,6 triệu");
  });

  it("merch không bị tính vào hạn mức", () => {
    const r = evaluatePurchaseRules(EMPTY_PURCHASE_USAGE, [
      { ...MERCH, quantity: 10 },
      { ...BOX, quantity: 2 },
    ]);
    expect(r.ok).toBe(true);
    expect(r.incomingValue).toBe(2_560_000);
    expect(r.incomingQuantity).toBe(2);
  });

  it("cộng dồn đơn trước và báo kêu xem lại Rule mua hàng", () => {
    const existing: AccountPurchaseUsage = { quantity: 1, value: 1_280_000, hasBox: true, orderCount: 1 };
    const ok = evaluatePurchaseRules(existing, [{ ...BOX, quantity: 1 }], "@fan");
    expect(ok.ok).toBe(true);
    const over = evaluatePurchaseRules(existing, [{ ...BOX, quantity: 1 }, { ...PACK, quantity: 1 }], "@fan");
    expect(over.ok).toBe(false);
    expect(over.message).toContain("chưa đúng rule mua hàng");
    expect(over.message).toContain("@fan");
    expect(over.remainingValue).toBe(1_320_000);
  });

  it("usageFromPublicQuota suy ra giá trị đã dùng", () => {
    expect(
      usageFromPublicQuota({ maxQuantity: 0, maxValue: 2_600_000, remainingQuantity: 0, remainingValue: 2_600_000 }),
    ).toMatchObject({ value: 0, orderCount: 0 });
    expect(
      usageFromPublicQuota({ maxQuantity: 0, maxValue: 2_600_000, remainingQuantity: 0, remainingValue: 1_320_000 }),
    ).toMatchObject({ value: 1_280_000, orderCount: 1 });
  });
});
