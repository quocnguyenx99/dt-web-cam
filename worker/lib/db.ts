import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { DEFAULT_SETTINGS, type Settings, settingsSchema } from "../../shared/schemas";
import type { Customer, OrderDetail, OrderItem, OrderSummary, Product } from "../../shared/types";
import * as schema from "../db/schema";
import { customers, orderEvents, orderItems, orders, products, settings } from "../db/schema";

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}
export type DB = ReturnType<typeof createDb>;

const itemCount = sql<number>`(select coalesce(sum(${orderItems.quantity}), 0) from ${orderItems} where ${orderItems.orderId} = ${orders.id})`;

const summaryColumns = {
  id: orders.id,
  code: orders.code,
  customerId: orders.customerId,
  socialName: customers.socialName,
  status: orders.status,
  cancelledAt: orders.cancelledAt,
  paymentStatus: orders.paymentStatus,
  paymentMethod: orders.paymentMethod,
  paidAmount: orders.paidAmount,
  feeMode: orders.feeMode,
  feeRate: orders.feeRate,
  feeAmount: orders.feeAmount,
  subtotal: orders.subtotal,
  total: orders.total,
  itemCount,
  noteInternal: orders.noteInternal,
  createdAt: orders.createdAt,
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

/** Đơn còn mở = chưa giao và chưa huỷ. */
export function openOrderCondition(): SQL {
  return and(sql`${orders.cancelledAt} is null`, inArray(orders.status, ["preparing", "ready"])) as SQL;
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

/** Ảnh chỉ được xoá khỏi R2 khi không còn sản phẩm hay món trong đơn nào dùng. */
export async function isImageInUse(db: DB, key: string): Promise<boolean> {
  const [p, i] = await Promise.all([
    db.select({ id: products.id }).from(products).where(eq(products.imageKey, key)).limit(1),
    db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.imageKey, key)).limit(1),
  ]);
  return p.length > 0 || i.length > 0;
}
