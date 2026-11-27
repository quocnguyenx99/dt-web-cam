import type { FeeMode } from "./constants";

export const PROMO_MIN_QUANTITY = 4;
export const PROMO_DISCOUNT_AMOUNT = 20_000;

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export function calcFee(mode: FeeMode, rate: number, totalQuantity: number): number {
  if (rate <= 0) return 0;
  return mode === "per_item" ? rate * totalQuantity : rate;
}

/** Khuyến mãi: đơn từ 4 món trở lên được giảm 20.000đ. */
export function calcDiscount(totalQuantity: number, subtotal?: number): number {
  if (totalQuantity < PROMO_MIN_QUANTITY) return 0;
  if (subtotal !== undefined) return Math.min(Math.max(0, subtotal), PROMO_DISCOUNT_AMOUNT);
  return PROMO_DISCOUNT_AMOUNT;
}

/** shippingFee null = phí ship báo sau, chưa cộng vào tổng. */
export function calcTotals(lines: PricedLine[], feeMode: FeeMode = "per_item", feeRate = 0, shippingFee: number | null = null) {
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const quantity = lines.reduce((s, l) => s + l.quantity, 0);
  const feeAmount = calcFee(feeMode, feeRate, quantity);
  const discountAmount = calcDiscount(quantity, subtotal);
  const total = Math.max(0, subtotal - discountAmount + feeAmount + (shippingFee ?? 0));
  return { subtotal, quantity, feeAmount, discountAmount, total };
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
}
