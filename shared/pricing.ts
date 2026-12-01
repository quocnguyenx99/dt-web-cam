import type { FeeMode } from "./constants";

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export function calcFee(mode: FeeMode, rate: number, totalQuantity: number): number {
  if (rate <= 0) return 0;
  return mode === "per_item" ? rate * totalQuantity : rate;
}

/** Khuyến mãi tự động cho đơn mới đã tắt (luôn trả về 0). */
export function calcDiscount(_totalQuantity: number, _subtotal?: number): number {
  return 0;
}

/** shippingFee null = phí ship báo sau, chưa cộng vào tổng. preservedDiscount giữ nguyên khuyến mãi đã lưu của đơn cũ khi sửa. */
export function calcTotals(
  lines: PricedLine[],
  feeMode: FeeMode = "per_item",
  feeRate = 0,
  shippingFee: number | null = null,
  preservedDiscount = 0,
) {
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const quantity = lines.reduce((s, l) => s + l.quantity, 0);
  const feeAmount = calcFee(feeMode, feeRate, quantity);
  const discountAmount = preservedDiscount > 0 ? preservedDiscount : calcDiscount(quantity, subtotal);
  const total = Math.max(0, subtotal - discountAmount + feeAmount + (shippingFee ?? 0));
  return { subtotal, quantity, feeAmount, discountAmount, total };
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
}
