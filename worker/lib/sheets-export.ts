import { type Fulfillment, type OrderStatus, type PaymentMethod, type PaymentStatus, type ProductKind, STATUS_SHORT } from "../../shared/constants";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/** Chặn formula injection khi xuất sang Google Sheets bằng cách thêm dấu nháy đơn ở đầu chuỗi nguy hiểm. */
export function sanitizeSheetCell(value: string): string {
  if (value.length > 0 && (FORMULA_PREFIX_RE.test(value) || FORMULA_PREFIX_RE.test(value.trimStart()))) {
    return `'${value}`;
  }
  return value;
}

function sanitizeOptionalSheetCell(value: string | null): string | null {
  return value === null ? null : sanitizeSheetCell(value);
}

export interface ExportCampaignInput {
  id: number;
  name: string;
}

export interface ExportProductInput {
  id: number;
  name: string;
  variant: string | null;
  kind: ProductKind;
  collection: string | null;
  isActive?: boolean;
}

export interface ExportOrderInput {
  id: number;
  code: number;
  socialName: string;
  total: number;
  fulfillment: Fulfillment;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  status: OrderStatus;
  cancelledAt: number | null;
}

export interface ExportOrderItemInput {
  orderId: number;
  productId: number | null;
  name: string;
  quantity: number;
}

export interface ExportRestockBatchInput {
  id: number;
  batchNumber: number;
  note: string | null;
  createdAt: number;
}

export interface ExportRestockItemInput {
  batchId: number;
  productId: number;
  quantity: number;
}

export interface ExportLegacyMoveInput {
  productId: number;
  quantity: number;
}

export interface SheetsExportProduct {
  id: number;
  name: string;
  variant: string | null;
  shortLabel: string;
  kind: ProductKind;
  collection: string | null;
  need: number;
  bought: number;
}

export interface SheetsExportOrder {
  code: number;
  socialName: string;
  quantities: Record<string, number>;
  extraItems: { name: string; quantity: number }[];
  total: number;
  fulfillment: Fulfillment;
  fulfillmentLabel: string;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paymentLabel: string;
  status: OrderStatus;
  statusLabel: string;
}

export interface SheetsExportRestockBatch {
  batchNumber: number;
  label: string;
  createdAt: number;
  note: string | null;
  quantities: Record<string, number>;
}

export interface SheetsExportPayload {
  campaignName: string;
  generatedAt: number;
  products: SheetsExportProduct[];
  orders: SheetsExportOrder[];
  restocks: SheetsExportRestockBatch[];
}

export function formatShortVariant(variant: string | null): string {
  if (!variant) return "";
  const trimmed = variant.trim();
  if (!trimmed) return "";
  const sizeOnly = trimmed.match(/^Size\s+(.+)$/i);
  if (sizeOnly) return `(${sizeOnly[1].trim()})`;
  const colorAndSize = trimmed.match(/^(.+?),\s*Size\s+(.+)$/i);
  if (colorAndSize) return `${colorAndSize[1].trim()} (${colorAndSize[2].trim()})`;
  return trimmed;
}

export function buildShortProductLabel(name: string, variant: string | null): string {
  const shortVar = formatShortVariant(variant);
  return shortVar ? `${name} · ${shortVar}` : name;
}

export function formatSheetFulfillmentLabel(fulfillment: Fulfillment): string {
  switch (fulfillment) {
    case "concert_day3":
      return "Day 3";
    case "concert_day4":
      return "Day 4";
    case "sg_pickup":
      return "Sài Gòn";
    case "sg_ship":
      return "SG – ship";
    case "concert":
      return "Concert";
  }
}

export function formatSheetPaymentLabel(paymentStatus: PaymentStatus, paymentMethod: PaymentMethod | null): string {
  if (paymentStatus !== "paid") return "Chưa thu";
  if (paymentMethod === "cash") return "Tiền mặt";
  if (paymentMethod === "transfer") return "Chuyển khoản";
  return "Đã thu";
}

export function buildSheetsExportPayload(input: {
  campaign: ExportCampaignInput;
  products: ExportProductInput[];
  orders: ExportOrderInput[];
  orderItems: ExportOrderItemInput[];
  restockBatches: ExportRestockBatchInput[];
  restockItems: ExportRestockItemInput[];
  legacyMoves?: ExportLegacyMoveInput[];
  generatedAt?: number;
}): SheetsExportPayload {
  // Chỉ xuất các sản phẩm đang mở bán trên shop công khai (giữ đúng thứ tự từ truy vấn)
  const offeredProducts = input.products.filter((p) => p.isActive !== false);
  const productIds = new Set(offeredProducts.map((p) => p.id));
  const activeOrders = input.orders.filter((o) => o.cancelledAt === null).sort((a, b) => a.code - b.code);
  const activeOrderIds = new Set(activeOrders.map((o) => o.id));

  const needByProduct = new Map<number, number>();
  const itemsByOrder = new Map<number, ExportOrderItemInput[]>();

  for (const item of input.orderItems) {
    if (!activeOrderIds.has(item.orderId) || item.quantity <= 0) continue;
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push(item);
    itemsByOrder.set(item.orderId, list);
    if (item.productId !== null && productIds.has(item.productId)) {
      needByProduct.set(item.productId, (needByProduct.get(item.productId) ?? 0) + item.quantity);
    }
  }

  const boughtByProduct = new Map<number, number>();
  const batchQuantitiesByBatchId = new Map<number, Record<string, number>>();
  for (const ri of input.restockItems) {
    if (!productIds.has(ri.productId) || ri.quantity === 0) continue;
    boughtByProduct.set(ri.productId, (boughtByProduct.get(ri.productId) ?? 0) + ri.quantity);
    const qMap = batchQuantitiesByBatchId.get(ri.batchId) ?? {};
    const key = String(ri.productId);
    qMap[key] = (qMap[key] ?? 0) + ri.quantity;
    batchQuantitiesByBatchId.set(ri.batchId, qMap);
  }

  for (const lm of input.legacyMoves ?? []) {
    if (!productIds.has(lm.productId) || lm.quantity === 0) continue;
    boughtByProduct.set(lm.productId, (boughtByProduct.get(lm.productId) ?? 0) + lm.quantity);
  }

  const products: SheetsExportProduct[] = offeredProducts.map((p) => ({
    id: p.id,
    name: sanitizeSheetCell(p.name),
    variant: sanitizeOptionalSheetCell(p.variant),
    shortLabel: sanitizeSheetCell(buildShortProductLabel(p.name, p.variant)),
    kind: p.kind,
    collection: sanitizeOptionalSheetCell(p.collection),
    need: needByProduct.get(p.id) ?? 0,
    bought: boughtByProduct.get(p.id) ?? 0,
  }));

  const orders: SheetsExportOrder[] = activeOrders.map((o) => {
    const quantities: Record<string, number> = {};
    const extraMap = new Map<string, number>();

    for (const item of itemsByOrder.get(o.id) ?? []) {
      if (item.productId !== null && productIds.has(item.productId)) {
        const key = String(item.productId);
        quantities[key] = (quantities[key] ?? 0) + item.quantity;
      } else {
        const safeName = sanitizeSheetCell(item.name);
        extraMap.set(safeName, (extraMap.get(safeName) ?? 0) + item.quantity);
      }
    }

    return {
      code: o.code,
      socialName: sanitizeSheetCell(o.socialName),
      quantities,
      extraItems: [...extraMap.entries()].map(([name, quantity]) => ({ name, quantity })),
      total: o.total,
      fulfillment: o.fulfillment,
      fulfillmentLabel: sanitizeSheetCell(formatSheetFulfillmentLabel(o.fulfillment)),
      paymentStatus: o.paymentStatus,
      paymentMethod: o.paymentMethod,
      paymentLabel: sanitizeSheetCell(formatSheetPaymentLabel(o.paymentStatus, o.paymentMethod)),
      status: o.status,
      statusLabel: sanitizeSheetCell(STATUS_SHORT[o.status]),
    };
  });

  const restocks: SheetsExportRestockBatch[] = [...input.restockBatches]
    .sort((a, b) => a.batchNumber - b.batchNumber || a.id - b.id)
    .map((b) => ({
      batchNumber: b.batchNumber,
      label: sanitizeSheetCell(`Lần mua ${b.batchNumber}`),
      createdAt: b.createdAt,
      note: sanitizeOptionalSheetCell(b.note),
      quantities: batchQuantitiesByBatchId.get(b.id) ?? {},
    }));

  return {
    campaignName: sanitizeSheetCell(input.campaign.name),
    generatedAt: input.generatedAt ?? Date.now(),
    products,
    orders,
    restocks,
  };
}
