import type { OrderStatus } from "../../shared/constants";
import type { StockSummary } from "../../shared/types";

/** Logic số lượng kho thuần (không đụng DB) để dễ test. */

export interface DemandLine {
  orderId: number;
  productId: number | null;
  quantity: number;
  status: OrderStatus;
  cancelled: boolean;
  /** Thứ tự ưu tiên soạn: xác nhận trước soạn trước */
  priority: number;
}

export interface RestockQtyLine {
  productId: number;
  quantity: number;
}

export interface ProductStockFigures {
  need: number;
  bought: number;
  missing: number;
  surplus: number;
}

export interface CombinedStockResult {
  summary: StockSummary;
  byProduct: Map<number, ProductStockFigures>;
  legacyMovedTotal: number;
}

/**
 * Tính số liệu kho gộp toàn đợt (không tách theo nơi nhận):
 * - Cần mua = tổng SL trong các đơn chưa huỷ (chỉ tính sản phẩm thuộc danh mục đợt)
 * - Đã mua = tổng SL từ các lần nhập hàng (+ stock_moves cũ nếu có)
 * - Còn thiếu = max(0, cần mua − đã mua)
 * - Dư = max(0, đã mua − cần mua)
 */
export function computeCombinedStock(
  productIds: number[],
  activeOrderCount: number,
  lines: DemandLine[],
  restockLines: RestockQtyLine[],
  legacyMoveLines: RestockQtyLine[] = [],
): CombinedStockResult {
  const byProduct = new Map<number, ProductStockFigures>();
  for (const id of productIds) {
    byProduct.set(id, { need: 0, bought: 0, missing: 0, surplus: 0 });
  }

  let totalNeed = 0;
  for (const l of lines) {
    if (l.cancelled || l.productId === null) continue;
    const fig = byProduct.get(l.productId);
    if (fig) {
      fig.need += l.quantity;
      totalNeed += l.quantity;
    }
  }

  for (const r of restockLines) {
    const fig = byProduct.get(r.productId);
    if (fig) fig.bought += r.quantity;
  }

  let legacyMovedTotal = 0;
  for (const m of legacyMoveLines) {
    legacyMovedTotal += m.quantity;
    const fig = byProduct.get(m.productId);
    if (fig) fig.bought += m.quantity;
  }

  let totalMissing = 0;
  for (const fig of byProduct.values()) {
    fig.missing = Math.max(0, fig.need - fig.bought);
    fig.surplus = Math.max(0, fig.bought - fig.need);
    totalMissing += fig.missing;
  }

  return {
    summary: {
      activeOrderCount,
      totalNeed,
      totalMissing,
    },
    byProduct,
    legacyMovedTotal,
  };
}

/**
 * Gợi ý đơn "Đã tiếp nhận" nào soạn được ngay theo kho gộp:
 * tồn = tổng đã mua − đơn "Đã đủ hàng" − đơn "Đã giao",
 * duyệt đơn theo thứ tự xác nhận, đơn nào mọi món đều đủ thì nhận và trừ tồn.
 */
export function findCombinedPackableOrders(
  lines: DemandLine[],
  restockLines: RestockQtyLine[],
  legacyMoveLines: RestockQtyLine[] = [],
): number[] {
  const available = new Map<number, number>();
  const add = (productId: number, n: number) => available.set(productId, (available.get(productId) ?? 0) + n);

  for (const r of restockLines) add(r.productId, r.quantity);
  for (const m of legacyMoveLines) add(m.productId, m.quantity);

  for (const l of lines) {
    if (l.cancelled || l.productId === null) continue;
    if (l.status === "delivered" || l.status === "ready") add(l.productId, -l.quantity);
  }

  const byOrder = new Map<number, DemandLine[]>();
  for (const l of lines) {
    if (l.cancelled || l.status !== "preparing") continue;
    const list = byOrder.get(l.orderId) ?? [];
    list.push(l);
    byOrder.set(l.orderId, list);
  }

  const queue = [...byOrder.entries()].sort(([a, la], [b, lb]) => la[0].priority - lb[0].priority || a - b);

  const packable: number[] = [];
  for (const [orderId, orderLines] of queue) {
    const need = new Map<number, number>();
    for (const l of orderLines) {
      if (l.productId === null) continue;
      need.set(l.productId, (need.get(l.productId) ?? 0) + l.quantity);
    }
    if ([...need].every(([productId, n]) => (available.get(productId) ?? 0) >= n)) {
      for (const [productId, n] of need) add(productId, -n);
      packable.push(orderId);
    }
  }
  return packable;
}
