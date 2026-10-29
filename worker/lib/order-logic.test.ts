import { describe, expect, it } from "vitest";
import {
  applyStateChange,
  BusinessError,
  describeItemChanges,
  evaluateItemUpdate,
  type ItemRow,
  type OrderState,
  type ProductRef,
  resolveItems,
} from "./order-logic";

const products = new Map<number, ProductRef>([
  [1, { id: 1, name: "Móc khoá", variant: "Đỏ", imageKey: "a.webp", price: 50000 }],
  [2, { id: 2, name: "Card", variant: null, imageKey: null, price: 20000 }],
]);

const existing: ItemRow[] = [
  { id: 10, productId: 1, name: "Móc khoá – Đỏ", imageKey: "a.webp", unitPrice: 45000, quantity: 1, addedAt: 0 },
];

const baseState: OrderState = {
  status: "preparing",
  cancelledAt: null,
  paymentStatus: "unpaid",
  paymentMethod: null,
  paidAmount: 0,
  total: 100000,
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
    expect(r.items[0]).toMatchObject({ id: 10, unitPrice: 45000, quantity: 2 });
    expect(r.items[1]).toMatchObject({ id: null, productId: 2, unitPrice: 20000, quantity: 3, addedAt: 999 });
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

describe("evaluateItemUpdate", () => {
  const items: ItemRow[] = [{ ...existing[0], quantity: 2 }];

  it("thêm món vào đơn đã soạn xong thì lùi về đang soạn", () => {
    const r = evaluateItemUpdate({ ...baseState, status: "ready" }, items, 1, "per_item", 5000);
    expect(r.revertedToPreparing).toBe(true);
    expect(r).toMatchObject({ subtotal: 90000, feeAmount: 10000, total: 100000 });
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

describe("describeItemChanges", () => {
  it("tóm tắt thêm, bớt, đổi số lượng", () => {
    const after: ItemRow[] = [
      { ...existing[0], quantity: 3 },
      { id: null, productId: 2, name: "Card", imageKey: null, unitPrice: 20000, quantity: 1, addedAt: 1 },
    ];
    expect(describeItemChanges(existing, after)).toBe("Móc khoá – Đỏ: 1 → 3; +Card ×1");
    expect(describeItemChanges(existing, existing)).toBeNull();
  });
});
