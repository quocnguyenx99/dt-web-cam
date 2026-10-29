import type { FeeMode, OrderStatus, PaymentMethod, PaymentStatus } from "../../shared/constants";
import { calcTotals } from "../../shared/pricing";
import type { OrderLineInput, OrderStateInput } from "../../shared/schemas";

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
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
  addedAt: number;
}

export interface ProductRef {
  id: number;
  name: string;
  variant: string | null;
  imageKey: string | null;
  price: number;
}

export function productDisplayName(p: Pick<ProductRef, "name" | "variant">): string {
  return p.variant ? `${p.name} – ${p.variant}` : p.name;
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
    if (input.status === "preparing") {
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
  total: number;
  /** Thêm món vào đơn "Đã soạn xong" → lùi về "Đang soạn" */
  revertedToPreparing: boolean;
  /** Đơn đã thu mà tổng tăng → về "Chưa thu", giữ paidAmount để biết còn thiếu bao nhiêu */
  revertedToUnpaid: boolean;
  extraToCollect: number;
}

/** Quy tắc khi sửa món của đơn đang mở. */
export function evaluateItemUpdate(
  order: Pick<OrderState, "status" | "cancelledAt" | "paymentStatus" | "paidAmount">,
  items: ItemRow[],
  addedQuantity: number,
  feeMode: FeeMode,
  feeRate: number,
): ItemUpdateOutcome {
  if (order.cancelledAt !== null) throw new BusinessError("Đơn đã huỷ, không sửa được món");
  if (order.status === "delivered") throw new BusinessError("Đơn đã giao, hãy tạo đơn mới cho khách");
  const totals = calcTotals(items, feeMode, feeRate);
  const revertedToPreparing = order.status === "ready" && addedQuantity > 0;
  const revertedToUnpaid = order.paymentStatus === "paid" && totals.total > order.paidAmount;
  return {
    subtotal: totals.subtotal,
    feeAmount: totals.feeAmount,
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

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateOrderCode(length = 5): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}
