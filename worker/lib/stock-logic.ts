import { type Fulfillment, locationOf, type OrderStatus, STOCK_LOCATIONS, type StockLocation } from "../../shared/constants";
import type { StockFigures } from "../../shared/types";

/** Logic số lượng kho thuần (không đụng DB) để dễ test. */

export interface DemandLine {
  orderId: number;
  productId: number | null;
  quantity: number;
  fulfillment: Fulfillment;
  status: OrderStatus;
  cancelled: boolean;
  /** Thứ tự ưu tiên soạn: xác nhận trước soạn trước */
  priority: number;
}

export interface MoveLine {
  productId: number;
  location: StockLocation;
  quantity: number;
}

function emptyFigures(): StockFigures {
  return { pending: 0, need: 0, bought: 0, toBuy: 0, surplus: 0, delivered: 0, remaining: 0 };
}

const key = (productId: number, location: StockLocation) => `${productId}:${location}`;

/** Tính Cần / Đã mua / Cần mua thêm… cho từng món ở từng nơi. */
export function computeStock(
  productIds: number[],
  lines: DemandLine[],
  moves: MoveLine[],
): Map<number, Record<StockLocation, StockFigures>> {
  const result = new Map<number, Record<StockLocation, StockFigures>>();
  for (const id of productIds) result.set(id, { warehouse: emptyFigures(), concert: emptyFigures() });

  for (const l of lines) {
    if (l.cancelled || l.productId === null) continue;
    const fig = result.get(l.productId)?.[locationOf(l.fulfillment)];
    if (!fig) continue;
    if (l.status === "pending") fig.pending += l.quantity;
    else {
      fig.need += l.quantity;
      if (l.status === "delivered") fig.delivered += l.quantity;
    }
  }
  for (const m of moves) {
    const fig = result.get(m.productId)?.[m.location];
    if (fig) fig.bought += m.quantity;
  }
  for (const byLoc of result.values()) {
    for (const loc of STOCK_LOCATIONS) {
      const f = byLoc[loc];
      f.toBuy = Math.max(0, f.need - f.bought);
      f.surplus = Math.max(0, f.bought - f.need);
      f.remaining = f.need - f.delivered;
    }
  }
  return result;
}

/**
 * Gợi ý đơn "Đã tiếp nhận" nào soạn được ngay: tồn = đã mua − đã giao − đơn "Đã đủ hàng" (đã giữ hàng),
 * duyệt đơn theo thứ tự xác nhận, đơn nào mọi món đều đủ thì nhận và trừ tồn.
 */
export function findPackableOrders(lines: DemandLine[], moves: MoveLine[]): number[] {
  const available = new Map<string, number>();
  const add = (k: string, n: number) => available.set(k, (available.get(k) ?? 0) + n);

  for (const m of moves) add(key(m.productId, m.location), m.quantity);
  for (const l of lines) {
    if (l.cancelled || l.productId === null) continue;
    if (l.status === "delivered" || l.status === "ready") add(key(l.productId, locationOf(l.fulfillment)), -l.quantity);
  }

  const byOrder = new Map<number, DemandLine[]>();
  for (const l of lines) {
    if (l.cancelled || l.status !== "preparing") continue;
    byOrder.set(l.orderId, [...(byOrder.get(l.orderId) ?? []), l]);
  }
  const queue = [...byOrder.entries()].sort(([a, la], [b, lb]) => la[0].priority - lb[0].priority || a - b);

  const packable: number[] = [];
  for (const [orderId, orderLines] of queue) {
    const need = new Map<string, number>();
    for (const l of orderLines) {
      if (l.productId === null) continue;
      const k = key(l.productId, locationOf(l.fulfillment));
      need.set(k, (need.get(k) ?? 0) + l.quantity);
    }
    if ([...need].every(([k, n]) => (available.get(k) ?? 0) >= n)) {
      for (const [k, n] of need) add(k, -n);
      packable.push(orderId);
    }
  }
  return packable;
}
