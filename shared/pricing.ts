import type { FeeMode } from "./constants";

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export function calcFee(mode: FeeMode, rate: number, totalQuantity: number): number {
  if (rate <= 0) return 0;
  return mode === "per_item" ? rate * totalQuantity : rate;
}

export function calcTotals(lines: PricedLine[], feeMode: FeeMode, feeRate: number) {
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const quantity = lines.reduce((s, l) => s + l.quantity, 0);
  const feeAmount = calcFee(feeMode, feeRate, quantity);
  return { subtotal, quantity, feeAmount, total: subtotal + feeAmount };
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
}
