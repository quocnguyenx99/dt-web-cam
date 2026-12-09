import type { ProductKind } from "./constants";
import { formatVnd } from "./pricing";
import type { PublicPurchaseUsage } from "./types";

/** Loại sản phẩm bị tính vào hạn mức mua (Box thẻ + Pack thẻ). Merch không bị giới hạn. */
export const LIMITED_PRODUCT_KINDS: readonly ProductKind[] = ["box", "pack"];

export function isLimitedKind(kind: ProductKind | null | undefined): boolean {
  return kind != null && LIMITED_PRODUCT_KINDS.includes(kind);
}

/**
 * Giới hạn mua hàng tập trung 1 nơi (mỗi tài khoản Threads / mỗi đợt bán).
 * Rule hiện tại: tổng tiền Box + Pack tối đa 2.600.000đ, không giới hạn số món (maxQuantity = 0).
 * Giữ 2 khoá normal/withBox để tương thích hợp đồng cũ; hiện cùng 1 mức.
 */
const CARD_LIMIT = { maxQuantity: 0, maxValue: 2_600_000 } as const;
export const PURCHASE_LIMITS = {
  normal: CARD_LIMIT,
  withBox: CARD_LIMIT,
} as const;

export interface PurchaseLimitSpec {
  maxQuantity: number;
  maxValue: number;
}

export interface AccountPurchaseUsage {
  /** Tổng số lượng món Box/Pack từ các đơn chưa huỷ trong đợt */
  quantity: number;
  /** Tổng giá trị Box/Pack (unitPrice * quantity, trước khuyến mãi) từ các đơn chưa huỷ trong đợt */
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
  const limited = incoming.filter((l) => isLimitedKind(l.kind));
  const incomingQuantity = limited.reduce((s, l) => s + Math.max(0, l.quantity), 0);
  const incomingValue = limited.reduce((s, l) => s + l.unitPrice * Math.max(0, l.quantity), 0);
  const incomingHasBox = incoming.some((l) => l.quantity > 0 && l.kind === "box");

  const hasBox = existing.hasBox || incomingHasBox;
  const limits = getLimitsForBoxState(hasBox);
  const totalQuantity = existing.quantity + incomingQuantity;
  const totalValue = existing.value + incomingValue;
  const exceededQuantity = limits.maxQuantity > 0 && totalQuantity > limits.maxQuantity;
  const exceededValue = totalValue > limits.maxValue;
  const ok = !exceededQuantity && !exceededValue;
  const remainingQuantity = limits.maxQuantity > 0 ? Math.max(0, limits.maxQuantity - existing.quantity) : 0;
  const remainingValue = Math.max(0, limits.maxValue - existing.value);

  const message = ok
    ? null
    : formatViolationMessage({
        displayName,
        existing,
        hasBox,
        limits,
        incomingQuantity,
        incomingValue,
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

function formatShortLimit(amount: number): string {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? String(millions)
      : String(Number(millions.toFixed(2))).replace(".", ",");
    return `${formatted} triệu`;
  }
  if (amount >= 1_000 && amount % 1_000 === 0) {
    return `${amount / 1_000}k`;
  }
  return formatVnd(amount);
}

function formatViolationMessage(args: {
  displayName?: string | null;
  existing: AccountPurchaseUsage;
  hasBox: boolean;
  limits: PurchaseLimitSpec;
  incomingQuantity: number;
  incomingValue: number;
}): string {
  const { displayName, existing, limits, incomingValue } = args;
  const cleanName = displayName?.trim();

  if (existing.quantity > 0 || existing.value > 0) {
    const who = cleanName ? `tài khoản ${cleanName}` : "tài khoản này";
    return `Đơn này chưa đúng rule mua hàng của ${who}. Bạn xem lại Rule mua hàng ở trên giúp shop nhé.`;
  }

  return `Mỗi tài khoản Threads chỉ được mua Box thẻ và Pack thẻ tổng tối đa ${formatShortLimit(limits.maxValue)} (hiện chọn ${formatVnd(incomingValue)}).`;
}
