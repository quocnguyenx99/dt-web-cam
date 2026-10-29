import { and, asc, count, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import { ORDER_STATUSES, type OrderStatus } from "../../shared/constants";
import { normalizeName } from "../../shared/normalize";
import { calcTotals } from "../../shared/pricing";
import { createOrderSchema, orderStateSchema, splitOrderSchema, updateOrderSchema } from "../../shared/schemas";
import type { UpdateOrderResult } from "../../shared/types";
import { customers, orderEvents, orderItems, orders, products } from "../db/schema";
import { containsText, type DB, findOrderDetail, findOrderSummaries } from "../lib/db";
import {
  applyStateChange,
  BusinessError,
  describeItemChanges,
  type EventDraft,
  evaluateItemUpdate,
  generateOrderCode,
  type ItemRow,
  type ProductRef,
  resolveItems,
} from "../lib/order-logic";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

type Tab = OrderStatus | "cancelled" | "all";

async function loadProducts(db: DB, ids: number[]): Promise<Map<number, ProductRef>> {
  if (!ids.length) return new Map();
  const rows = await db.select().from(products).where(inArray(products.id, ids));
  return new Map(rows.map((p) => [p.id, p]));
}

async function loadOrderRow(db: DB, id: number | null) {
  const row = id ? await db.select().from(orders).where(eq(orders.id, id)).get() : undefined;
  if (!row) throw new BusinessError("Không tìm thấy đơn hàng", 404);
  return row;
}

async function loadItemRows(db: DB, orderId: number): Promise<ItemRow[]> {
  return db
    .select({
      id: orderItems.id,
      productId: orderItems.productId,
      name: orderItems.name,
      imageKey: orderItems.imageKey,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
      addedAt: orderItems.addedAt,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));
}

function eventRows(orderId: number, actor: string | null, drafts: EventDraft[], now: number) {
  return drafts.map((d) => ({ orderId, actor, createdAt: now, ...d }));
}

/** Tạo đơn, thử lại khi trùng mã đơn (rất hiếm). */
async function insertOrderWithCode(db: DB, values: Omit<typeof orders.$inferInsert, "code">) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db
        .insert(orders)
        .values({ ...values, code: generateOrderCode() })
        .returning()
        .get();
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  throw new Error("Không tạo được mã đơn");
}

function itemInsertValues(orderId: number, items: ItemRow[]) {
  return items.map((i) => ({
    orderId,
    productId: i.productId,
    name: i.name,
    imageKey: i.imageKey,
    unitPrice: i.unitPrice,
    quantity: i.quantity,
    lineTotal: i.unitPrice * i.quantity,
    addedAt: i.addedAt,
  }));
}

export const orderRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const tab = (c.req.query("tab") ?? "all") as Tab;
    const conditions: (SQL | undefined)[] = [];
    if (tab === "cancelled") conditions.push(isNotNull(orders.cancelledAt));
    else {
      conditions.push(isNull(orders.cancelledAt));
      if ((ORDER_STATUSES as readonly string[]).includes(tab)) conditions.push(eq(orders.status, tab as OrderStatus));
    }
    if (c.req.query("unpaid") === "1") conditions.push(eq(orders.paymentStatus, "unpaid"));
    const q = normalizeName(c.req.query("q") ?? "");
    if (q) conditions.push(sql`(${containsText(customers.nameNormalized, q)} or ${orders.code} = ${q.toUpperCase()})`);
    const customerId = parseId(c.req.query("customerId") ?? "");
    if (customerId) conditions.push(eq(orders.customerId, customerId));

    // Đơn đang chờ xử lý: cũ nhất lên đầu (soạn theo thứ tự). Còn lại: mới nhất lên đầu.
    const direction = tab === "preparing" || tab === "ready" ? "asc" : "desc";
    return c.json(await findOrderSummaries(c.var.db, and(...conditions), direction, 300));
  })
  .get("/counts", async (c) => {
    const db = c.var.db;
    const [byStatus, cancelled, unpaid] = await Promise.all([
      db.select({ status: orders.status, n: count() }).from(orders).where(isNull(orders.cancelledAt)).groupBy(orders.status),
      db.select({ n: count() }).from(orders).where(isNotNull(orders.cancelledAt)),
      db
        .select({ n: count() })
        .from(orders)
        .where(and(isNull(orders.cancelledAt), eq(orders.paymentStatus, "unpaid"))),
    ]);
    const result = { preparing: 0, ready: 0, delivered: 0, cancelled: cancelled[0].n, unpaid: unpaid[0].n };
    for (const r of byStatus) result[r.status] = r.n;
    return c.json(result);
  })
  .get("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    const order = id ? await findOrderDetail(c.var.db, id) : null;
    if (!order) return c.json({ error: "Không tìm thấy đơn hàng" }, 404);
    return c.json(order);
  })
  .post("/", validate("json", createOrderSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.var.db;
    const customer = await db.select({ id: customers.id }).from(customers).where(eq(customers.id, input.customerId)).get();
    if (!customer) throw new BusinessError("Không tìm thấy khách hàng", 404);

    const now = Date.now();
    const productMap = await loadProducts(
      db,
      input.items.map((l) => l.productId),
    );
    const { items } = resolveItems(
      [],
      input.items.map(({ itemId: _, ...l }) => l),
      productMap,
      now,
    );
    const totals = calcTotals(items, input.feeMode, input.feeRate);
    const order = await insertOrderWithCode(db, {
      customerId: input.customerId,
      feeMode: input.feeMode,
      feeRate: input.feeRate,
      feeAmount: totals.feeAmount,
      subtotal: totals.subtotal,
      total: totals.total,
      noteInternal: input.noteInternal,
      createdAt: now,
      updatedAt: now,
    });
    await db.batch([
      db.insert(orderItems).values(itemInsertValues(order.id, items)),
      db.insert(orderEvents).values(eventRows(order.id, c.var.actor, [{ action: "create", fromValue: null, toValue: null }], now)),
    ]);
    return c.json(await findOrderDetail(db, order.id), 201);
  })
  .put("/:id", validate("json", updateOrderSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.var.db;
    const order = await loadOrderRow(db, parseId(c.req.param("id")));
    const existing = await loadItemRows(db, order.id);
    const now = Date.now();

    const productMap = await loadProducts(
      db,
      input.items.filter((l) => !l.itemId).map((l) => l.productId),
    );
    const { items, removedIds, addedQuantity } = resolveItems(existing, input.items, productMap, now);
    const outcome = evaluateItemUpdate(order, items, addedQuantity, input.feeMode, input.feeRate);

    const events: EventDraft[] = [];
    const itemChanges = describeItemChanges(existing, items);
    if (itemChanges) events.push({ action: "items", fromValue: null, toValue: itemChanges });
    if (input.feeMode !== order.feeMode || input.feeRate !== order.feeRate) {
      events.push({ action: "fee", fromValue: `${order.feeMode}:${order.feeRate}`, toValue: `${input.feeMode}:${input.feeRate}` });
    }
    if ((input.noteInternal ?? null) !== order.noteInternal) events.push({ action: "note", fromValue: null, toValue: input.noteInternal ?? null });
    if (outcome.revertedToPreparing) events.push({ action: "auto_status", fromValue: "ready", toValue: "preparing" });
    if (outcome.revertedToUnpaid) {
      events.push({ action: "auto_unpaid", fromValue: String(order.paidAmount), toValue: String(outcome.extraToCollect) });
    }

    const statements: BatchItem<"sqlite">[] = [];
    if (removedIds.length) statements.push(db.delete(orderItems).where(inArray(orderItems.id, removedIds)));
    for (const i of items) {
      if (i.id === null) continue;
      const before = existing.find((e) => e.id === i.id);
      if (before && before.quantity !== i.quantity) {
        statements.push(
          db
            .update(orderItems)
            .set({ quantity: i.quantity, lineTotal: i.unitPrice * i.quantity })
            .where(eq(orderItems.id, i.id)),
        );
      }
    }
    const fresh = items.filter((i) => i.id === null);
    if (fresh.length) statements.push(db.insert(orderItems).values(itemInsertValues(order.id, fresh)));
    statements.push(
      db
        .update(orders)
        .set({
          feeMode: input.feeMode,
          feeRate: input.feeRate,
          feeAmount: outcome.feeAmount,
          subtotal: outcome.subtotal,
          total: outcome.total,
          noteInternal: input.noteInternal,
          updatedAt: now,
          ...(outcome.revertedToPreparing ? { status: "preparing" as const, readyAt: null } : {}),
          ...(outcome.revertedToUnpaid ? { paymentStatus: "unpaid" as const, paidAt: null } : {}),
        })
        .where(eq(orders.id, order.id)),
    );
    if (events.length) statements.push(db.insert(orderEvents).values(eventRows(order.id, c.var.actor, events, now)));
    await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

    return c.json<UpdateOrderResult>({
      order: (await findOrderDetail(db, order.id))!,
      revertedToPreparing: outcome.revertedToPreparing,
      revertedToUnpaid: outcome.revertedToUnpaid,
      extraToCollect: outcome.extraToCollect,
    });
  })
  .patch("/:id/state", validate("json", orderStateSchema), async (c) => {
    const db = c.var.db;
    const order = await loadOrderRow(db, parseId(c.req.param("id")));
    const now = Date.now();
    const { patch, events } = applyStateChange(order, c.req.valid("json"), now);
    if (events.length) {
      await db.batch([
        db
          .update(orders)
          .set({ ...patch, updatedAt: now })
          .where(eq(orders.id, order.id)),
        db.insert(orderEvents).values(eventRows(order.id, c.var.actor, events, now)),
      ]);
    }
    return c.json((await findOrderDetail(db, order.id))!);
  })
  .post("/:id/split", validate("json", splitOrderSchema), async (c) => {
    const db = c.var.db;
    const order = await loadOrderRow(db, parseId(c.req.param("id")));
    if (order.cancelledAt !== null || order.status === "delivered") {
      throw new BusinessError("Chỉ tách được món của đơn đang mở");
    }
    const existing = await loadItemRows(db, order.id);
    const moveIds = new Set(c.req.valid("json").itemIds);
    const moving = existing.filter((i) => moveIds.has(i.id as number));
    const staying = existing.filter((i) => !moveIds.has(i.id as number));
    if (moving.length !== moveIds.size) throw new BusinessError("Món không thuộc đơn này", 400);
    if (!staying.length) throw new BusinessError("Phải giữ lại ít nhất 1 món trong đơn gốc", 400);

    const now = Date.now();
    const keepTotals = calcTotals(staying, order.feeMode, order.feeRate);
    const newTotals = calcTotals(moving, order.feeMode, order.feeRate);
    const created = await insertOrderWithCode(db, {
      customerId: order.customerId,
      feeMode: order.feeMode,
      feeRate: order.feeRate,
      feeAmount: newTotals.feeAmount,
      subtotal: newTotals.subtotal,
      total: newTotals.total,
      createdAt: now,
      updatedAt: now,
    });
    const movedText = moving.map((i) => `${i.name} ×${i.quantity}`).join("; ");
    await db.batch([
      db
        .update(orderItems)
        .set({ orderId: created.id })
        .where(inArray(orderItems.id, [...moveIds])),
      db
        .update(orders)
        .set({ feeAmount: keepTotals.feeAmount, subtotal: keepTotals.subtotal, total: keepTotals.total, updatedAt: now })
        .where(eq(orders.id, order.id)),
      db.insert(orderEvents).values([
        ...eventRows(order.id, c.var.actor, [{ action: "split_out", fromValue: null, toValue: `${created.code}: ${movedText}` }], now),
        ...eventRows(created.id, c.var.actor, [{ action: "split_in", fromValue: order.code, toValue: movedText }], now),
      ]),
    ]);
    return c.json({ original: await findOrderDetail(db, order.id), created: await findOrderDetail(db, created.id) }, 201);
  });
