import { describe, expect, it, vi } from "vitest";
import {
  applyStateChange,
  BusinessError,
  describeItemChanges,
  enforcePostInsertPurchaseLimit,
  evaluateItemUpdate,
  maskAddress,
  maskPhone,
  type ItemRow,
  type OrderState,
  type ProductRef,
  type PublicProductRef,
  resolveItems,
  toPublicLookupOrder,
  validatePublicFulfillment,
  validatePublicOrderProducts,
} from "./order-logic";

const products = new Map<number, ProductRef>([
  [1, { id: 1, name: "Móc khoá", kind: "merch", variant: "Đỏ", imageKey: "a.webp", price: 50000 }],
  [2, { id: 2, name: "Card", kind: "pack", variant: null, imageKey: null, price: 20000 }],
]);

const existing: ItemRow[] = [
  { id: 10, productId: 1, productKind: "merch", name: "Móc khoá – Đỏ", imageKey: "a.webp", unitPrice: 45000, quantity: 1, addedAt: 0 },
];

const baseState: OrderState = {
  status: "preparing",
  cancelledAt: null,
  paymentStatus: "unpaid",
  paymentMethod: null,
  paidAmount: 0,
  total: 100000,
  confirmedAt: 1,
  readyAt: null,
  deliveredAt: null,
  paidAt: null,
};

describe("resolveItems", () => {
  it("giữ giá đã chốt của món cũ và chốt giá hiện tại cho món mới", () => {
    const r = resolveItems(
      existing,
      [
        { itemId: 10, productId: 1, quantity: 2 },
        { productId: 2, quantity: 3 },
      ],
      products,
      999,
    );
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ id: 10, unitPrice: 45000, quantity: 2, productKind: "merch" });
    expect(r.items[1]).toMatchObject({ id: null, productId: 2, unitPrice: 20000, quantity: 3, productKind: "pack", addedAt: 999 });
    expect(r.addedQuantity).toBe(4);
    expect(r.removedIds).toEqual([]);
  });

  it("món mới trùng sản phẩm thì cộng dồn vào dòng cũ", () => {
    const r = resolveItems(
      existing,
      [
        { itemId: 10, productId: 1, quantity: 1 },
        { productId: 1, quantity: 2 },
      ],
      products,
      999,
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ id: 10, quantity: 3, unitPrice: 45000 });
    expect(r.addedQuantity).toBe(2);
  });

  it("món bị bỏ khỏi danh sách thì bị xoá", () => {
    const r = resolveItems(existing, [{ productId: 2, quantity: 1 }], products, 999);
    expect(r.removedIds).toEqual([10]);
    expect(r.items).toHaveLength(1);
  });

  it("báo lỗi khi itemId không thuộc đơn", () => {
    expect(() => resolveItems(existing, [{ itemId: 77, productId: 1, quantity: 1 }], products, 1)).toThrow(BusinessError);
  });
});

describe("validatePublicOrderProducts", () => {
  const publicProducts = new Map<number, PublicProductRef>([
    [1, { id: 1, name: "Móc khoá", kind: "merch", variant: "Đỏ", imageKey: null, price: 50000, isActive: true, soldOut: false }],
    [2, { id: 2, name: "Áo", kind: "merch", variant: "Size M", imageKey: null, price: 350000, isActive: true, soldOut: true }],
    [3, { id: 3, name: "Mũ", kind: "merch", variant: null, imageKey: null, price: 200000, isActive: false, soldOut: false }],
  ]);

  it("cho phép đặt món đang bán và chưa sold out", () => {
    expect(() => validatePublicOrderProducts([{ productId: 1 }], publicProducts)).not.toThrow();
  });

  it("từ chối món ẩn trên web hoặc không tồn tại theo mặc định, cho phép món ẩn khi allowInactive: true", () => {
    expect(() => validatePublicOrderProducts([{ productId: 3 }], publicProducts)).toThrow(BusinessError);
    expect(() => validatePublicOrderProducts([{ productId: 999 }], publicProducts)).toThrow(BusinessError);
    expect(() => validatePublicOrderProducts([{ productId: 3 }], publicProducts, { allowInactive: true })).not.toThrow();
    expect(() => validatePublicOrderProducts([{ productId: 999 }], publicProducts, { allowInactive: true })).toThrow(BusinessError);
  });

  it("từ chối món đã sold out với thông báo tiếng Việt rõ ràng", () => {
    expect(() => validatePublicOrderProducts([{ productId: 1 }, { productId: 2 }], publicProducts)).toThrowError(
      /sold out.*Áo – Size M/i,
    );
  });
});

describe("validatePublicFulfillment", () => {
  it("chấp nhận DAY 3 trước mốc hết hạn và từ chối sau 2026-12-06 00:00:00 VN", () => {
    expect(() => validatePublicFulfillment("concert_day3", Date.parse("2026-12-05T23:59:59+07:00"))).not.toThrow();
    expect(() => validatePublicFulfillment("concert_day3", Date.parse("2026-12-06T00:00:00+07:00"))).toThrow(BusinessError);
  });

  it("từ chối DAY 4 sau 2026-12-07 00:00:00 VN, luôn chấp nhận SG", () => {
    expect(() => validatePublicFulfillment("concert_day4", Date.parse("2026-12-06T23:59:59+07:00"))).not.toThrow();
    expect(() => validatePublicFulfillment("concert_day4", Date.parse("2026-12-07T00:00:00+07:00"))).toThrow(BusinessError);
    expect(() => validatePublicFulfillment("sg_pickup", Date.parse("2027-01-01T00:00:00+07:00"))).not.toThrow();
  });
});

describe("enforcePostInsertPurchaseLimit", () => {
  it("keeps the order when post-insert usage (excluding current order) + current items stay within limits", async () => {
    const cancelOrder = vi.fn(async () => {});
    await enforcePostInsertPurchaseLimit({
      usageExcludingCurrent: { quantity: 2, value: 240_000, hasBox: false, orderCount: 1 },
      incomingItems: [{ quantity: 3, unitPrice: 120_000, kind: "pack" }],
      socialName: "@fan",
      cancelOrder,
    });
    expect(cancelOrder).not.toHaveBeenCalled();
  });

  it("auto-cancels and throws 409 when a concurrent order pushed usage over normal limit", async () => {
    const cancelOrder = vi.fn(async () => {});
    const err = await enforcePostInsertPurchaseLimit({
      usageExcludingCurrent: { quantity: 18, value: 2_430_000, hasBox: false, orderCount: 1 },
      incomingItems: [{ quantity: 2, unitPrice: 135_000, kind: "pack" }],
      socialName: "@fan",
      cancelOrder,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(BusinessError);
    expect(err.status).toBe(409);
    expect(err.message).toContain("chưa đúng rule mua hàng");
    expect(cancelOrder).toHaveBeenCalledTimes(1);
    expect(cancelOrder).toHaveBeenCalledWith(err.message);
  });

  it("auto-cancels and throws 409 when a concurrent box order pushed Box/Pack value over 2.6M", async () => {
    const cancelOrder = vi.fn(async () => {});
    const err = await enforcePostInsertPurchaseLimit({
      usageExcludingCurrent: { quantity: 2, value: 2_560_000, hasBox: true, orderCount: 1 },
      incomingItems: [{ quantity: 1, unitPrice: 135_000, kind: "pack" }],
      socialName: "@fan",
      cancelOrder,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(BusinessError);
    expect(err.status).toBe(409);
    expect(err.message).toContain("chưa đúng rule mua hàng");
    expect(cancelOrder).toHaveBeenCalledTimes(1);
  });
});

describe("evaluateItemUpdate", () => {
  const items: ItemRow[] = [{ ...existing[0], quantity: 2 }];

  it("thêm món vào đơn đã soạn xong thì lùi về đang soạn", () => {
    const r = evaluateItemUpdate({ ...baseState, status: "ready" }, items, 1, "per_item", 5000);
    expect(r.revertedToPreparing).toBe(true);
    expect(r).toMatchObject({ subtotal: 90000, feeAmount: 10000, discountAmount: 0, total: 100000 });
  });

  it("sửa đơn lên 4 món không áp dụng khuyến mãi mới", () => {
    const fourItems: ItemRow[] = [{ ...existing[0], quantity: 4 }];
    const r = evaluateItemUpdate(baseState, fourItems, 3, "per_item", 0);
    expect(r).toMatchObject({ subtotal: 180000, feeAmount: 0, discountAmount: 0, total: 180000 });
  });

  it("sửa đơn cũ đã lưu discountAmount thì giữ nguyên mức giảm đã lưu", () => {
    const fourItems: ItemRow[] = [{ ...existing[0], quantity: 4 }];
    const r = evaluateItemUpdate({ ...baseState, discountAmount: 20000 }, fourItems, 0, "per_item", 0);
    expect(r).toMatchObject({ subtotal: 180000, feeAmount: 0, discountAmount: 20000, total: 160000 });
  });

  it("chỉ giảm món thì vẫn giữ đã soạn xong", () => {
    const r = evaluateItemUpdate({ ...baseState, status: "ready" }, items, 0, "per_order", 0);
    expect(r.revertedToPreparing).toBe(false);
  });

  it("đơn đã thu mà tổng tăng thì về chưa thu, tính tiền cần thu thêm", () => {
    const r = evaluateItemUpdate({ ...baseState, paymentStatus: "paid", paidAmount: 60000 }, items, 1, "per_order", 0);
    expect(r.revertedToUnpaid).toBe(true);
    expect(r.extraToCollect).toBe(30000);
  });

  it("không cho sửa đơn đã giao hoặc đã huỷ", () => {
    expect(() => evaluateItemUpdate({ ...baseState, status: "delivered" }, items, 1, "per_item", 0)).toThrow(BusinessError);
    expect(() => evaluateItemUpdate({ ...baseState, cancelledAt: 1 }, items, 1, "per_item", 0)).toThrow(BusinessError);
  });
});

describe("applyStateChange", () => {
  it("chuyển sang sẵn sàng rồi đã giao, ghi thời gian", () => {
    const a = applyStateChange(baseState, { status: "ready" }, 100);
    expect(a.patch).toMatchObject({ status: "ready", readyAt: 100, deliveredAt: null });
    const b = applyStateChange({ ...baseState, ...a.patch }, { status: "delivered" }, 200);
    expect(b.patch).toMatchObject({ status: "delivered", readyAt: 100, deliveredAt: 200 });
  });

  it("lùi về đang soạn thì xoá mốc thời gian sau", () => {
    const r = applyStateChange({ ...baseState, status: "ready", readyAt: 100 }, { status: "preparing" }, 300);
    expect(r.patch).toMatchObject({ status: "preparing", readyAt: null, deliveredAt: null });
    expect(r.events[0]).toMatchObject({ action: "status", fromValue: "ready", toValue: "preparing" });
  });

  it("đánh dấu đã thu bắt buộc có hình thức và lưu số tiền đã thu", () => {
    expect(() => applyStateChange(baseState, { paymentStatus: "paid" }, 1)).toThrow(BusinessError);
    const r = applyStateChange(baseState, { paymentStatus: "paid", paymentMethod: "transfer" }, 5);
    expect(r.patch).toMatchObject({ paymentStatus: "paid", paymentMethod: "transfer", paidAmount: 100000, paidAt: 5 });
  });

  it("hoàn tác đã thu về chưa thu", () => {
    const r = applyStateChange({ ...baseState, paymentStatus: "paid", paymentMethod: "cash", paidAmount: 100000, paidAt: 5 }, { paymentStatus: "unpaid" }, 9);
    expect(r.patch).toMatchObject({ paymentStatus: "unpaid", paymentMethod: null, paidAmount: 0, paidAt: null });
  });

  it("đơn huỷ không đổi trạng thái được, khôi phục thì được", () => {
    const cancelled = { ...baseState, cancelledAt: 50 };
    expect(() => applyStateChange(cancelled, { status: "ready" }, 1)).toThrow(BusinessError);
    const r = applyStateChange(cancelled, { cancelled: false, status: "ready" }, 60);
    expect(r.patch).toMatchObject({ cancelledAt: null, status: "ready" });
  });
});

describe("xác nhận đơn khách tự đặt", () => {
  const pending = { ...baseState, status: "pending" as const, confirmedAt: null };
  it("xác nhận ghi mốc confirmedAt, hoàn tác về chờ xác nhận thì bỏ mốc", () => {
    const a = applyStateChange(pending, { status: "preparing" }, 42);
    expect(a.patch).toMatchObject({ status: "preparing", confirmedAt: 42 });
    const b = applyStateChange({ ...pending, ...a.patch }, { status: "pending" }, 50);
    expect(b.patch).toMatchObject({ status: "pending", confirmedAt: null, readyAt: null });
  });
  it("đổi trạng thái sau đó giữ nguyên mốc xác nhận ban đầu", () => {
    const r = applyStateChange({ ...baseState, confirmedAt: 7 }, { status: "ready" }, 99);
    expect(r.patch.confirmedAt).toBe(7);
  });
  it("từ chối = huỷ đơn chờ xác nhận", () => {
    expect(applyStateChange(pending, { cancelled: true }, 5).patch).toMatchObject({ cancelledAt: 5 });
  });
});

describe("che thông tin trên bill công khai", () => {
  it("SĐT chỉ hiện 2 số đầu và 2 số cuối", () => {
    expect(maskPhone("0901 234 582")).toBe("09******82");
    expect(maskPhone(null)).toBeNull();
  });
  it("địa chỉ luôn che phần đường/số nhà dù chỉ có 1, 2 hay nhiều phần", () => {
    expect(maskAddress("12 Lê Lợi, P. Bến Nghé, Q.1, TP.HCM")).toBe("***, Q.1, TP.HCM");
    expect(maskAddress("12 Lê Lợi, Q.1")).toBe("***, Q.1");
    expect(maskAddress("nhà riêng")).toBe("***");
    expect(maskAddress(null)).toBeNull();
  });
});

describe("toPublicLookupOrder", () => {
  it("chỉ trả thông tin tóm tắt tối thiểu, không lộ PII hay accessKey", () => {
    const result = toPublicLookupOrder(
      {
        code: 27,
        status: "preparing",
        cancelledAt: null,
        createdAt: 1_764_000_000_000,
        total: 400_000,
        paymentStatus: "unpaid",
      },
      [
        { name: "Áo thun – Đen", quantity: 2 },
        { name: "Móc khoá", quantity: 1 },
      ],
    );

    expect(result).toEqual({
      code: 27,
      status: "preparing",
      cancelled: false,
      createdAt: 1_764_000_000_000,
      itemCount: 3,
      itemSummary: "Áo thun – Đen ×2, Móc khoá",
      total: 400_000,
      paymentStatus: "unpaid",
    });
    expect(Object.keys(result).sort()).toEqual([
      "cancelled",
      "code",
      "createdAt",
      "itemCount",
      "itemSummary",
      "paymentStatus",
      "status",
      "total",
    ]);
  });
});

describe("describeItemChanges", () => {
  it("tóm tắt thêm, bớt, đổi số lượng", () => {
    const after: ItemRow[] = [
      { ...existing[0], quantity: 3 },
      { id: null, productId: 2, productKind: "pack", name: "Card", imageKey: null, unitPrice: 20000, quantity: 1, addedAt: 1 },
    ];
    expect(describeItemChanges(existing, after)).toBe("Móc khoá – Đỏ: 1 → 3; +Card ×1");
    expect(describeItemChanges(existing, existing)).toBeNull();
  });
});
