import type { ProductKind } from "./constants";
import { formatVnd } from "./pricing";
import type { PublicPurchaseUsage } from "./types";

/** Giới hạn mua hàng tập trung 1 nơi (mỗi tài khoản Threads / mỗi đợt bán). */
export const PURCHASE_LIMITS = {
  normal: {
    maxQuantity: 5,
    maxValue: 800_000,
  },
  withBox: {
    maxQuantity: 3,
    maxValue: 1_600_000,
  },
} as const;

export interface PurchaseLimitSpec {
  maxQuantity: number;
  maxValue: number;
}

export interface AccountPurchaseUsage {
  /** Tổng số lượng món từ các đơn chưa huỷ trong đợt */
  quantity: number;
  /** Tổng giá trị hàng (unitPrice * quantity, trước khuyến mãi) từ các đơn chưa huỷ trong đợt */
  value: number;
  /** Tài khoản đã đặt ít nhất 1 sản phẩm loại 'box' trong đợt chưa */
  hasBox: boolean;
  /** Số đơn chưa huỷ trong đợt */
  orderCount: number;
}

export const EMPTY_PURCHASE_USAGE: AccountPurchaseUsage = {
  quantity: 0,
  value: 0,
  hasBox: false,
  orderCount: 0,
};

export interface CartPurchaseLine {
  quantity: number;
  unitPrice: number;
  kind: ProductKind;
}

export interface PurchaseRuleResult {
  ok: boolean;
  hasBox: boolean;
  limits: PurchaseLimitSpec;
  existingQuantity: number;
  existingValue: number;
  incomingQuantity: number;
  incomingValue: number;
  totalQuantity: number;
  totalValue: number;
  remainingQuantity: number;
  remainingValue: number;
  exceededQuantity: boolean;
  exceededValue: boolean;
  message: string | null;
}

export function getLimitsForBoxState(hasBox: boolean): PurchaseLimitSpec {
  return hasBox ? PURCHASE_LIMITS.withBox : PURCHASE_LIMITS.normal;
}

/** Suy ra usage nội bộ từ phản hồi hạn mức tối giản của API công khai (suy luận rule Box từ cặp maxQuantity/maxValue). */
export function usageFromPublicQuota(quota: PublicPurchaseUsage): AccountPurchaseUsage {
  const hasBox =
    quota.maxQuantity === PURCHASE_LIMITS.withBox.maxQuantity &&
    quota.maxValue === PURCHASE_LIMITS.withBox.maxValue;
  const quantity = Math.max(0, quota.maxQuantity - quota.remainingQuantity);
  const value = Math.max(0, quota.maxValue - quota.remainingValue);
  const usedAny = quota.remainingQuantity < quota.maxQuantity || quota.remainingValue < quota.maxValue;
  return {
    quantity,
    value,
    hasBox,
    orderCount: usedAny ? 1 : 0,
  };
}

export function evaluatePurchaseRules(
  existing: AccountPurchaseUsage,
  incoming: CartPurchaseLine[],
  displayName?: string | null,
): PurchaseRuleResult {
  const incomingQuantity = incoming.reduce((s, l) => s + Math.max(0, l.quantity), 0);
  const incomingValue = incoming.reduce((s, l) => s + l.unitPrice * Math.max(0, l.quantity), 0);
  const incomingHasBox = incoming.some((l) => l.quantity > 0 && l.kind === "box");

  const hasBox = existing.hasBox || incomingHasBox;
  const limits = getLimitsForBoxState(hasBox);
  const totalQuantity = existing.quantity + incomingQuantity;
  const totalValue = existing.value + incomingValue;
  const exceededQuantity = totalQuantity > limits.maxQuantity;
  const exceededValue = totalValue > limits.maxValue;
  const ok = !exceededQuantity && !exceededValue;
  const remainingQuantity = Math.max(0, limits.maxQuantity - existing.quantity);
  const remainingValue = Math.max(0, limits.maxValue - existing.value);

  const message = ok
    ? null
    : formatViolationMessage({
        displayName,
        existing,
        incomingHasBox,
        hasBox,
        limits,
        incomingQuantity,
        incomingValue,
        remainingQuantity,
        remainingValue,
      });

  return {
    ok,
    hasBox,
    limits,
    existingQuantity: existing.quantity,
    existingValue: existing.value,
    incomingQuantity,
    incomingValue,
    totalQuantity,
    totalValue,
    remainingQuantity,
    remainingValue,
    exceededQuantity,
    exceededValue,
    message,
  };
}

function formatViolationMessage(args: {
  displayName?: string | null;
  existing: AccountPurchaseUsage;
  incomingHasBox: boolean;
  hasBox: boolean;
  limits: PurchaseLimitSpec;
  incomingQuantity: number;
  incomingValue: number;
  remainingQuantity: number;
  remainingValue: number;
}): string {
  const { displayName, existing, incomingHasBox, hasBox, limits, incomingQuantity, incomingValue, remainingQuantity, remainingValue } = args;
  const cleanName = displayName?.trim();
  const who = cleanName ? `Tài khoản ${cleanName}` : "Tài khoản này";
  const boxNote = hasBox ? " (áp dụng rule Box thẻ)" : "";

  if (existing.quantity > 0) {
    if (!existing.hasBox && incomingHasBox && existing.quantity >= limits.maxQuantity) {
      return `${who} đã đặt ${existing.quantity} món (${formatVnd(existing.value)}). Đơn có Box thẻ chỉ được tối đa ${limits.maxQuantity} món (${formatVnd(limits.maxValue)}) nên không thể thêm Box thẻ vào tài khoản này nữa.`;
    }
    if (remainingQuantity === 0 || remainingValue === 0) {
      return `${who} đã đặt ${existing.quantity}/${limits.maxQuantity} món (${formatVnd(existing.value)}/${formatVnd(limits.maxValue)})${boxNote}, đã đạt giới hạn của đợt này và không thể đặt thêm.`;
    }
    return `${who} đã đặt ${existing.quantity}/${limits.maxQuantity} món (${formatVnd(existing.value)}/${formatVnd(limits.maxValue)})${boxNote}. Bạn chỉ có thể thêm ${remainingQuantity} món nữa, tối đa ${formatVnd(remainingValue)}.`;
  }

  if (hasBox) {
    return `Đơn có Box thẻ chỉ được tối đa ${limits.maxQuantity} món và ${formatVnd(limits.maxValue)} (hiện chọn ${incomingQuantity} món, ${formatVnd(incomingValue)}).`;
  }
  return `Mỗi tài khoản Threads chỉ được mua tối đa ${limits.maxQuantity} món và ${formatVnd(limits.maxValue)} (hiện chọn ${incomingQuantity} món, ${formatVnd(incomingValue)}).`;
}
