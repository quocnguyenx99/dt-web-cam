import type { FeeMode, OrderStatus, PaymentMethod, PaymentStatus, ProductKind, PublicFulfillment } from "../../shared/constants";
import { getExpiredFulfillmentMessage, isFulfillmentAvailable } from "../../shared/fulfillment";
import { calcTotals } from "../../shared/pricing";
import { type AccountPurchaseUsage, type CartPurchaseLine, evaluatePurchaseRules } from "../../shared/purchase-rules";
import type { OrderLineInput, OrderStateInput } from "../../shared/schemas";
import type { OrderItem, OrderSummary, PublicLookupOrder } from "../../shared/types";

/** Logic nghiệp vụ thuần (không đụng DB) để dễ test. */

export class BusinessError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409 = 409,
  ) {
    super(message);
  }
}

export interface ItemRow {
  id: number | null;
  productId: number | null;
  productKind: ProductKind;
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
  addedAt: number;
}

export interface ProductRef {
  id: number;
  name: string;
  kind?: ProductKind;
  variant: string | null;
  imageKey: string | null;
  price: number;
}

export interface PublicProductRef extends ProductRef {
  kind: ProductKind;
  isActive: boolean;
  soldOut: boolean;
}

export function productDisplayName(p: Pick<ProductRef, "name" | "variant">): string {
  return p.variant ? `${p.name} – ${p.variant}` : p.name;
}

/** Kiểm tra ngày nhận hàng công khai theo giờ Việt Nam (nhận `nowMs` để dễ test). */
export function validatePublicFulfillment(fulfillment: PublicFulfillment, nowMs: number): void {
  if (!isFulfillmentAvailable(fulfillment, nowMs)) {
    throw new BusinessError(getExpiredFulfillmentMessage(fulfillment), 409);
  }
}

/**
 * Kiểm tra lại hạn mức mua ngay sau khi chèn đơn (chống race condition khi 2 request chạy song song).
 * Nếu tổng usage (các đơn khác đã lưu + đơn vừa chèn) vượt rule → tự huỷ đơn vừa tạo và trả lỗi 409.
 */
export async function enforcePostInsertPurchaseLimit(args: {
  usageExcludingCurrent: AccountPurchaseUsage;
  incomingItems: CartPurchaseLine[];
  socialName: string;
  cancelOrder: (reason: string) => Promise<void>;
}): Promise<void> {
  const recheck = evaluatePurchaseRules(args.usageExcludingCurrent, args.incomingItems, args.socialName);
  if (!recheck.ok) {
    const message = recheck.message ?? "Đơn hàng vượt giới hạn mua của đợt này";
    await args.cancelOrder(message);
    throw new BusinessError(message, 409);
  }
}

/** Kiểm tra danh sách món đặt hàng: mặc định từ chối món ẩn trên web hoặc sold out (trừ khi allowInactive = true cho admin). */
export function validatePublicOrderProducts(
  lines: Pick<OrderLineInput, "productId">[],
  products: Map<number, PublicProductRef>,
  options: { allowInactive?: boolean } = {},
): void {
  const soldOutNames: string[] = [];
  const seenSoldOut = new Set<number>();

  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product || (!options.allowInactive && !product.isActive)) {
      throw new BusinessError("Có món vừa hết hoặc ngừng bán, vui lòng tải lại trang và chọn lại", 409);
    }
    if (!options.allowInactive && product.soldOut && !seenSoldOut.has(product.id)) {
      seenSoldOut.add(product.id);
      soldOutNames.push(productDisplayName(product));
    }
  }

  if (soldOutNames.length) {
    throw new BusinessError(`Món đã sold out (hết hàng): ${soldOutNames.join(", ")}. Vui lòng bỏ chọn và thử lại`, 409);
  }
}

/**
 * Áp danh sách món mới lên danh sách món hiện có.
 * - Dòng có itemId: giữ nguyên tên/ảnh/giá đã chốt, chỉ đổi số lượng.
 * - Dòng mới trùng sản phẩm với dòng đang có: cộng dồn số lượng.
 * - Dòng mới còn lại: chốt giá hiện tại của sản phẩm, addedAt = now.
 * - Dòng hiện có không còn trong danh sách: bị xoá.
 */
export function resolveItems(
  existing: ItemRow[],
  lines: OrderLineInput[],
  products: Map<number, ProductRef>,
  now: number,
): { items: ItemRow[]; removedIds: number[]; addedQuantity: number } {
  const byId = new Map(existing.filter((i) => i.id !== null).map((i) => [i.id as number, i]));
  const kept: ItemRow[] = [];
  const keptIds = new Set<number>();
  const newLines: OrderLineInput[] = [];

  for (const line of lines) {
    const current = line.itemId ? byId.get(line.itemId) : undefined;
    if (line.itemId && !current) throw new BusinessError("Món không thuộc đơn này", 400);
    if (current && !keptIds.has(current.id as number)) {
      keptIds.add(current.id as number);
      kept.push({ ...current, quantity: line.quantity });
    } else {
      newLines.push(line);
    }
  }

  const fresh: ItemRow[] = [];
  for (const line of newLines) {
    const target = kept.find((i) => i.productId === line.productId) ?? fresh.find((i) => i.productId === line.productId);
    if (target) {
      target.quantity += line.quantity;
      continue;
    }
    const p = products.get(line.productId);
    if (!p) throw new BusinessError("Sản phẩm không tồn tại", 400);
    fresh.push({
      id: null,
      productId: p.id,
      productKind: p.kind ?? "merch",
      name: productDisplayName(p),
      imageKey: p.imageKey,
      unitPrice: p.price,
      quantity: line.quantity,
      addedAt: now,
    });
  }

  const items = [...kept, ...fresh];
  const removedIds = [...byId.keys()].filter((id) => !keptIds.has(id));
  const beforeQty = new Map<number, number>();
  for (const i of existing) if (i.id !== null) beforeQty.set(i.id, i.quantity);
  let addedQuantity = 0;
  for (const i of items) {
    const before = i.id !== null ? (beforeQty.get(i.id) ?? 0) : 0;
    if (i.quantity > before) addedQuantity += i.quantity - before;
  }
  return { items, removedIds, addedQuantity };
}

export interface OrderState {
  status: OrderStatus;
  cancelledAt: number | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  total: number;
  confirmedAt: number | null;
  readyAt: number | null;
  deliveredAt: number | null;
  paidAt: number | null;
}

export interface EventDraft {
  action: string;
  fromValue: string | null;
  toValue: string | null;
}

/** Đổi trạng thái hàng / thanh toán / huỷ, trả về bản vá + các sự kiện cần ghi lịch sử. */
export function applyStateChange(
  order: OrderState,
  input: OrderStateInput,
  now: number,
): { patch: Partial<OrderState>; events: EventDraft[] } {
  const patch: Partial<OrderState> = {};
  const events: EventDraft[] = [];
  const willBeCancelled = input.cancelled ?? order.cancelledAt !== null;

  if (input.cancelled !== undefined && input.cancelled !== (order.cancelledAt !== null)) {
    patch.cancelledAt = input.cancelled ? now : null;
    events.push({ action: input.cancelled ? "cancel" : "restore", fromValue: null, toValue: null });
  }

  const touchesOther = input.status !== undefined || input.paymentStatus !== undefined || input.paymentMethod !== undefined;
  if (willBeCancelled && touchesOther) {
    throw new BusinessError("Đơn đã huỷ, cần khôi phục trước khi đổi trạng thái");
  }

  if (input.status && input.status !== order.status) {
    patch.status = input.status;
    // Rời "Chờ xác nhận" lần đầu = shop xác nhận đơn; quay lại "Chờ xác nhận" (hoàn tác) thì bỏ mốc này
    patch.confirmedAt = input.status === "pending" ? null : (order.confirmedAt ?? now);
    if (input.status === "pending" || input.status === "preparing") {
      patch.readyAt = null;
      patch.deliveredAt = null;
    } else if (input.status === "ready") {
      patch.readyAt = order.readyAt ?? now;
      patch.deliveredAt = null;
    } else {
      patch.readyAt = order.readyAt ?? now;
      patch.deliveredAt = now;
    }
    events.push({ action: "status", fromValue: order.status, toValue: input.status });
  }

  const nextPayment = input.paymentStatus ?? order.paymentStatus;
  const nextMethod = input.paymentMethod !== undefined ? input.paymentMethod : order.paymentMethod;

  if (input.paymentStatus && input.paymentStatus !== order.paymentStatus) {
    if (input.paymentStatus === "paid") {
      if (!nextMethod) throw new BusinessError("Chọn hình thức thanh toán: tiền mặt hoặc chuyển khoản", 400);
      patch.paymentStatus = "paid";
      patch.paymentMethod = nextMethod;
      patch.paidAmount = order.total;
      patch.paidAt = now;
      events.push({ action: "payment", fromValue: "unpaid", toValue: `paid:${nextMethod}` });
    } else {
      patch.paymentStatus = "unpaid";
      patch.paymentMethod = null;
      patch.paidAmount = 0;
      patch.paidAt = null;
      events.push({ action: "payment", fromValue: `paid:${order.paymentMethod ?? ""}`, toValue: "unpaid" });
    }
  } else if (input.paymentMethod !== undefined && nextPayment === "paid" && input.paymentMethod !== order.paymentMethod) {
    if (!input.paymentMethod) throw new BusinessError("Đơn đã thu cần có hình thức thanh toán", 400);
    patch.paymentMethod = input.paymentMethod;
    events.push({ action: "payment_method", fromValue: order.paymentMethod, toValue: input.paymentMethod });
  }

  return { patch, events };
}

export interface ItemUpdateOutcome {
  subtotal: number;
  feeAmount: number;
  discountAmount: number;
  total: number;
  /** Thêm món vào đơn "Đã soạn xong" → lùi về "Đang soạn" */
  revertedToPreparing: boolean;
  /** Đơn đã thu mà tổng tăng → về "Chưa thu", giữ paidAmount để biết còn thiếu bao nhiêu */
  revertedToUnpaid: boolean;
  extraToCollect: number;
}

/** Quy tắc khi sửa món của đơn đang mở (giữ nguyên khuyến mãi đã lưu của đơn cũ). */
export function evaluateItemUpdate(
  order: Pick<OrderState, "status" | "cancelledAt" | "paymentStatus" | "paidAmount"> & { discountAmount?: number },
  items: ItemRow[],
  addedQuantity: number,
  feeMode: FeeMode,
  feeRate: number,
  shippingFee: number | null = null,
): ItemUpdateOutcome {
  if (order.cancelledAt !== null) throw new BusinessError("Đơn đã huỷ, không sửa được");
  if (order.status === "delivered") throw new BusinessError("Đơn đã giao, hãy tạo đơn mới cho khách");
  const totals = calcTotals(items, feeMode, feeRate, shippingFee, order.discountAmount ?? 0);
  const revertedToPreparing = order.status === "ready" && addedQuantity > 0;
  const revertedToUnpaid = order.paymentStatus === "paid" && totals.total > order.paidAmount;
  return {
    subtotal: totals.subtotal,
    feeAmount: totals.feeAmount,
    discountAmount: totals.discountAmount,
    total: totals.total,
    revertedToPreparing,
    revertedToUnpaid,
    extraToCollect: revertedToUnpaid ? totals.total - order.paidAmount : 0,
  };
}

/** Tóm tắt thay đổi món cho lịch sử, vd: "+Móc khoá A ×2; −Card B". */
export function describeItemChanges(before: ItemRow[], after: ItemRow[]): string | null {
  const parts: string[] = [];
  const afterById = new Map(after.filter((i) => i.id !== null).map((i) => [i.id, i]));
  for (const b of before) {
    const a = afterById.get(b.id);
    if (!a) parts.push(`−${b.name} ×${b.quantity}`);
    else if (a.quantity !== b.quantity) parts.push(`${b.name}: ${b.quantity} → ${a.quantity}`);
  }
  for (const a of after) if (a.id === null) parts.push(`+${a.name} ×${a.quantity}`);
  return parts.length ? parts.join("; ") : null;
}

const KEY_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** Mã ẩn trong link bill (~50 bit), không dò được như số đơn. */
export function generateAccessKey(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join("");
}

/** Che SĐT: 0901234582 → 09******82 */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 5) return "*".repeat(digits.length);
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

/** Che địa chỉ: luôn ẩn phần đường/số nhà, chỉ giữ quận/thành phố (tối đa 2 phần cuối). */
export function maskAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return "***";
  if (parts.length === 2) return `***, ${parts[1]}`;
  return `***, ${parts.slice(-2).join(", ")}`;
}

export function summarizeOrderItems(items: Pick<OrderItem, "name" | "quantity">[]): string {
  if (!items.length) return "";
  return items.map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name)).join(", ");
}

/** Tóm tắt đơn tối thiểu cho endpoint tra cứu bằng tên (không kèm PII hay accessKey). */
export function toPublicLookupOrder(
  o: Pick<OrderSummary, "code" | "status" | "cancelledAt" | "createdAt" | "total" | "paymentStatus">,
  items: Pick<OrderItem, "name" | "quantity">[],
): PublicLookupOrder {
  return {
    code: o.code,
    status: o.status,
    cancelled: o.cancelledAt !== null,
    createdAt: o.createdAt,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    itemSummary: summarizeOrderItems(items),
    total: o.total,
    paymentStatus: o.paymentStatus,
  };
}
