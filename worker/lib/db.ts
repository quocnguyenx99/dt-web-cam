import { and, asc, desc, eq, inArray, isNull, lt, ne, type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { AccountPurchaseUsage } from "../../shared/purchase-rules";
import { DEFAULT_SETTINGS, type Settings, settingsSchema } from "../../shared/schemas";
import type { CampaignPickupPhoto, Customer, OrderDetail, OrderItem, OrderSummary, Product } from "../../shared/types";
import * as schema from "../db/schema";
import { campaignPickupPhotos, campaigns, customers, orderEvents, orderItems, orders, products, settings } from "../db/schema";
import { type EventDraft, generateAccessKey, type ItemRow } from "./order-logic";

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}
export type DB = ReturnType<typeof createDb>;

const itemCount = sql<number>`(select coalesce(sum(${orderItems.quantity}), 0) from ${orderItems} where ${orderItems.orderId} = ${orders.id})`;

const summaryColumns = {
  id: orders.id,
  code: orders.code,
  accessKey: orders.accessKey,
  campaignId: orders.campaignId,
  customerId: orders.customerId,
  socialName: customers.socialName,
  source: orders.source,
  status: orders.status,
  cancelledAt: orders.cancelledAt,
  fulfillment: orders.fulfillment,
  recipientName: orders.recipientName,
  recipientPhone: orders.recipientPhone,
  recipientAddress: orders.recipientAddress,
  shippingFee: orders.shippingFee,
  customerNote: orders.customerNote,
  paymentStatus: orders.paymentStatus,
  paymentMethod: orders.paymentMethod,
  paidAmount: orders.paidAmount,
  feeMode: orders.feeMode,
  feeRate: orders.feeRate,
  feeAmount: orders.feeAmount,
  discountAmount: orders.discountAmount,
  subtotal: orders.subtotal,
  total: orders.total,
  itemCount,
  noteInternal: orders.noteInternal,
  createdAt: orders.createdAt,
  confirmedAt: orders.confirmedAt,
  readyAt: orders.readyAt,
  deliveredAt: orders.deliveredAt,
  paidAt: orders.paidAt,
  updatedAt: orders.updatedAt,
};

export async function findOrderSummaries(
  db: DB,
  where: SQL | undefined,
  order: "asc" | "desc" = "desc",
  limit = 200,
): Promise<OrderSummary[]> {
  const rows = await db
    .select(summaryColumns)
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(where)
    .orderBy(order === "asc" ? asc(orders.createdAt) : desc(orders.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, itemCount: Number(r.itemCount) }));
}

/** Đơn còn mở = chưa giao và chưa huỷ (gồm cả chờ xác nhận). */
export function openOrderCondition(): SQL {
  return and(sql`${orders.cancelledAt} is null`, inArray(orders.status, ["pending", "preparing", "ready"])) as SQL;
}

/** Tìm chứa chuỗi (đã chuẩn hoá), thoát ký tự đặc biệt của LIKE. */
export function containsText(column: SQLiteColumn, value: string): SQL {
  const escaped = value.replace(/[\\%_]/g, (m) => `\\${m}`);
  return sql`${column} like ${`%${escaped}%`} escape '\\'`;
}

export async function findOrderItems(db: DB, orderIds: number[]): Promise<Map<number, OrderItem[]>> {
  const map = new Map<number, OrderItem[]>();
  if (!orderIds.length) return map;
  const rows = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)).orderBy(asc(orderItems.id));
  for (const r of rows) {
    const list = map.get(r.orderId) ?? [];
    list.push({
      id: r.id,
      productId: r.productId,
      productKind: r.productKind,
      name: r.name,
      imageKey: r.imageKey,
      unitPrice: r.unitPrice,
      quantity: r.quantity,
      lineTotal: r.lineTotal,
      addedAt: r.addedAt,
    });
    map.set(r.orderId, list);
  }
  return map;
}

export async function findOrderDetail(db: DB, id: number): Promise<OrderDetail | null> {
  const [summary] = await findOrderSummaries(db, eq(orders.id, id), "desc", 1);
  if (!summary) return null;
  const [items, customer, events] = await Promise.all([
    findOrderItems(db, [id]),
    db.select().from(customers).where(eq(customers.id, summary.customerId)).get(),
    db.select().from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(desc(orderEvents.id)),
  ]);
  return {
    ...summary,
    items: items.get(id) ?? [],
    customer: toCustomer(customer!),
    events: events.map(({ orderId: _o, ...e }) => e),
  };
}

export function toCustomer(row: typeof customers.$inferSelect): Customer {
  return { id: row.id, socialName: row.socialName, platform: row.platform, note: row.note, createdAt: row.createdAt };
}

export function toProduct(row: typeof products.$inferSelect): Product {
  return row;
}

export async function findCampaign(db: DB, id: number | null) {
  return id ? db.select().from(campaigns).where(eq(campaigns.id, id)).get() : undefined;
}

export async function findCampaignPickupPhotos(db: DB, campaignIds: number[]): Promise<Map<number, CampaignPickupPhoto[]>> {
  const map = new Map<number, CampaignPickupPhoto[]>();
  if (!campaignIds.length) return map;
  const rows = await db
    .select()
    .from(campaignPickupPhotos)
    .where(inArray(campaignPickupPhotos.campaignId, campaignIds))
    .orderBy(asc(campaignPickupPhotos.sortOrder), asc(campaignPickupPhotos.id));
  for (const r of rows) {
    const list = map.get(r.campaignId) ?? [];
    list.push(r);
    map.set(r.campaignId, list);
  }
  return map;
}

/**
 * Tổng số lượng, giá trị hàng (trước giảm giá) và cờ Box thẻ của 1 tài khoản trong 1 đợt bán (bỏ qua đơn đã huỷ).
 * - `excludeOrderId`: dùng khi admin sửa đơn đang có.
 * - `beforeOrderId`: dùng cho hậu kiểm đồng thời — chỉ đếm các đơn có id nhỏ hơn để đảm bảo 1 đơn đi trước vẫn hợp lệ.
 */
export async function getAccountCampaignUsage(
  db: DB,
  campaignId: number,
  customerId: number,
  options?: number | { excludeOrderId?: number; beforeOrderId?: number },
): Promise<AccountPurchaseUsage> {
  const opts = typeof options === "number" ? { excludeOrderId: options } : (options ?? {});
  const conditions: SQL[] = [
    eq(orders.campaignId, campaignId),
    eq(orders.customerId, customerId),
    isNull(orders.cancelledAt),
  ];
  if (opts.excludeOrderId) conditions.push(ne(orders.id, opts.excludeOrderId));
  if (opts.beforeOrderId) conditions.push(lt(orders.id, opts.beforeOrderId));
  const row = await db
    .select({
      // Chỉ Box/Pack bị tính vào hạn mức; merch không cộng dồn.
      quantity: sql<number>`coalesce(sum(case when ${orderItems.productKind} in ('box','pack') then ${orderItems.quantity} else 0 end), 0)`,
      value: sql<number>`coalesce(sum(case when ${orderItems.productKind} in ('box','pack') then ${orderItems.unitPrice} * ${orderItems.quantity} else 0 end), 0)`,
      hasBox: sql<number>`coalesce(max(case when ${orderItems.productKind} = 'box' or ${products.kind} = 'box' then 1 else 0 end), 0)`,
      orderCount: sql<number>`count(distinct ${orders.id})`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(and(...conditions))
    .get();
  return {
    quantity: Number(row?.quantity ?? 0),
    value: Number(row?.value ?? 0),
    hasBox: Number(row?.hasBox ?? 0) > 0,
    orderCount: Number(row?.orderCount ?? 0),
  };
}

export async function getSettings(db: DB): Promise<Settings> {
  const row = await db.select().from(settings).where(eq(settings.key, "app")).get();
  if (!row) return DEFAULT_SETTINGS;
  const parsed = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...JSON.parse(row.value) });
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function saveSettings(db: DB, value: Settings): Promise<void> {
  await db
    .insert(settings)
    .values({ key: "app", value: JSON.stringify(value) })
    .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(value) } });
}

/** Ảnh chỉ được xoá khỏi R2 khi không còn sản phẩm, món trong đơn hay điểm nhận nào dùng. */
export async function isImageInUse(db: DB, key: string): Promise<boolean> {
  const [p, i, c, cp] = await Promise.all([
    db.select({ id: products.id }).from(products).where(eq(products.imageKey, key)).limit(1),
    db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.imageKey, key)).limit(1),
    db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.pickupImageKey, key)).limit(1),
    db.select({ id: campaignPickupPhotos.id }).from(campaignPickupPhotos).where(eq(campaignPickupPhotos.imageKey, key)).limit(1),
  ]);
  return p.length > 0 || i.length > 0 || c.length > 0 || cp.length > 0;
}

/** Tạo đơn với số đơn = lớn nhất + 1 (tính ngay trong câu lệnh insert), thử lại nếu 2 đơn tạo cùng lúc bị trùng số. */
export async function insertOrderWithNumber(db: DB, values: Omit<typeof orders.$inferInsert, "code" | "accessKey">) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db
        .insert(orders)
        .values({ ...values, code: sql`(select coalesce(max(${orders.code}), 0) + 1 from ${orders})`, accessKey: generateAccessKey() })
        .returning()
        .get();
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  throw new Error("Không tạo được số đơn");
}

/** Chèn đơn + danh sách món + sự kiện tạo đơn trong một D1 batch nguyên tử (cùng transaction). */
export async function insertOrderBatchWithNumber(
  db: DB,
  values: Omit<typeof orders.$inferInsert, "code" | "accessKey">,
  items: ItemRow[],
  actor: string | null,
  events: EventDraft[],
  now: number,
) {
  if (!items.length) throw new Error("Đơn hàng phải có ít nhất 1 món");
  for (let attempt = 0; attempt < 5; attempt++) {
    const accessKey = generateAccessKey();
    const orderIdRef = sql<number>`(select ${orders.id} from ${orders} where ${orders.accessKey} = ${accessKey} order by ${orders.id} desc limit 1)`;
    try {
      const [inserted] = await db.batch([
        db
          .insert(orders)
          .values({
            ...values,
            code: sql`(select coalesce(max(${orders.code}), 0) + 1 from ${orders})`,
            accessKey,
          })
          .returning(),
        db.insert(orderItems).values(itemInsertValues(orderIdRef, items)),
        db.insert(orderEvents).values(eventRows(orderIdRef, actor, events, now)),
      ]);
      const order = inserted[0];
      if (!order) throw new Error("Không tạo được đơn hàng");
      return order;
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  throw new Error("Không tạo được số đơn");
}

export function itemInsertValues(orderId: number | SQL<number>, items: ItemRow[]) {
  return items.map((i) => ({
    orderId,
    productId: i.productId,
    productKind: i.productKind,
    name: i.name,
    imageKey: i.imageKey,
    unitPrice: i.unitPrice,
    quantity: i.quantity,
    lineTotal: i.unitPrice * i.quantity,
    addedAt: i.addedAt,
  }));
}

export function eventRows(orderId: number | SQL<number>, actor: string | null, drafts: EventDraft[], now: number) {
  return drafts.map((d) => ({ orderId, actor, createdAt: now, ...d }));
}
