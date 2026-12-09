import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type Context, Hono } from "hono";
import {
  CONCERT_FULFILLMENTS,
  FULFILLMENT_LABEL,
  ORDER_STATUSES,
  type OrderStatus,
  SG_DAY_FULFILLMENTS,
  SG_FULFILLMENTS,
} from "../../shared/constants";
import { getExpirationCutoffMs, vnDayStartMs } from "../../shared/fulfillment";
import { normalizeName } from "../../shared/normalize";
import { calcTotals } from "../../shared/pricing";
import { evaluatePurchaseRules, type PurchaseRuleResult } from "../../shared/purchase-rules";
import { createOrderSchema, orderStateSchema, splitOrderSchema, updateOrderSchema } from "../../shared/schemas";
import type { OrderItemPreview, PurchaseLimitErrorBody, UpdateOrderResult } from "../../shared/types";
import { customers, orderEvents, orderItems, orders, products } from "../db/schema";
import {
  containsText,
  type DB,
  eventRows,
  findCampaign,
  findOrderDetail,
  findOrderSummaries,
  getAccountCampaignUsage,
  insertOrderWithNumber,
  itemInsertValues,
} from "../lib/db";
import {
  applyStateChange,
  BusinessError,
  describeItemChanges,
  type EventDraft,
  evaluateItemUpdate,
  type ItemRow,
  type ProductRef,
  resolveItems,
} from "../lib/order-logic";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

type Tab = OrderStatus | "cancelled" | "all";

function purchaseLimitResponse(c: Context<AppEnv>, ruleCheck: PurchaseRuleResult) {
  const message = ruleCheck.message ?? "Đơn hàng vượt giới hạn mua của đợt này";
  return c.json<PurchaseLimitErrorBody>(
    {
      error: message,
      code: "PURCHASE_LIMIT_EXCEEDED",
      ruleViolation: {
        message,
        hasBox: ruleCheck.hasBox,
        limits: ruleCheck.limits,
        existingQuantity: ruleCheck.existingQuantity,
        existingValue: ruleCheck.existingValue,
        incomingQuantity: ruleCheck.incomingQuantity,
        incomingValue: ruleCheck.incomingValue,
        totalQuantity: ruleCheck.totalQuantity,
        totalValue: ruleCheck.totalValue,
        exceededQuantity: ruleCheck.exceededQuantity,
        exceededValue: ruleCheck.exceededValue,
      },
    },
    409,
  );
}

/** Món phải thuộc đúng đợt của đơn. */
async function loadProducts(db: DB, ids: number[], campaignId: number): Promise<Map<number, ProductRef>> {
  if (!ids.length) return new Map();
  const rows = await db.select().from(products).where(inArray(products.id, ids));
  if (rows.some((p) => p.campaignId !== campaignId)) throw new BusinessError("Có món không thuộc đợt của đơn này", 400);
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
      productKind: orderItems.productKind,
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

function campaignFilter(raw: string | undefined): SQL | undefined {
  const id = parseId(raw ?? "");
  return id ? eq(orders.campaignId, id) : undefined;
}

/** Bỏ thông tin ship khi không phải đơn ship. */
function deliveryValues(input: { fulfillment: string; recipientName: string | null; recipientPhone: string | null; recipientAddress: string | null }) {
  const ship = input.fulfillment === "sg_ship";
  return {
    recipientName: ship ? input.recipientName : null,
    recipientPhone: ship ? input.recipientPhone : null,
    recipientAddress: ship ? input.recipientAddress : null,
  };
}

export const orderRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const tab = (c.req.query("tab") ?? "all") as Tab;
    const conditions: (SQL | undefined)[] = [campaignFilter(c.req.query("campaignId"))];
    if (tab === "cancelled") conditions.push(isNotNull(orders.cancelledAt));
    else {
      conditions.push(isNull(orders.cancelledAt));
      if ((ORDER_STATUSES as readonly string[]).includes(tab)) conditions.push(eq(orders.status, tab as OrderStatus));
    }
    if (c.req.query("unpaid") === "1") conditions.push(eq(orders.paymentStatus, "unpaid"));
    const where = c.req.query("where");
    if (where === "concert") conditions.push(inArray(orders.fulfillment, [...CONCERT_FULFILLMENTS]));
    if (where === "sg") conditions.push(inArray(orders.fulfillment, [...SG_FULFILLMENTS]));
    if (where === "concert_day3" || where === "concert_day4") conditions.push(eq(orders.fulfillment, where));
    if ((SG_DAY_FULFILLMENTS as readonly string[]).includes(where ?? "")) {
      conditions.push(eq(orders.fulfillment, where as (typeof SG_DAY_FULFILLMENTS)[number]));
    }
    if (where === "sg_nodate") conditions.push(inArray(orders.fulfillment, ["sg_pickup", "sg_ship"]));
    // Lọc theo ngày đặt (YYYY-MM-DD, giờ Việt Nam, gồm cả 2 đầu)
    const from = vnDayStartMs(c.req.query("from") ?? "");
    if (from !== null) conditions.push(gte(orders.createdAt, from));
    const to = c.req.query("to") ?? "";
    if (vnDayStartMs(to) !== null) conditions.push(lt(orders.createdAt, getExpirationCutoffMs(to)));
    const q = normalizeName(c.req.query("q") ?? "").replace(/^#/, "");
    if (q) {
      const code = /^\d+$/.test(q) ? Number(q) : null;
      conditions.push(code ? sql`(${containsText(customers.nameNormalized, q)} or ${orders.code} = ${code})` : containsText(customers.nameNormalized, q));
    }
    const customerId = parseId(c.req.query("customerId") ?? "");
    if (customerId) conditions.push(eq(orders.customerId, customerId));

    // Đơn đang chờ xử lý: cũ nhất lên đầu (xử lý theo thứ tự). Còn lại: mới nhất lên đầu.
    const direction = tab === "pending" || tab === "preparing" || tab === "ready" ? "asc" : "desc";
    const list = await findOrderSummaries(c.var.db, and(...conditions), direction, 500);
    // Kèm danh sách món để admin xem nhanh ngoài danh sách, khỏi bấm vào từng đơn.
    const itemsByOrder = new Map<number, OrderItemPreview[]>();
    const ids = list.map((o) => o.id);
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const rows = await c.var.db
        .select({ orderId: orderItems.orderId, name: orderItems.name, quantity: orderItems.quantity, productKind: orderItems.productKind })
        .from(orderItems)
        .where(inArray(orderItems.orderId, chunk))
        .orderBy(asc(orderItems.id));
      for (const r of rows) {
        const arr = itemsByOrder.get(r.orderId) ?? [];
        arr.push({ name: r.name, quantity: r.quantity, productKind: r.productKind });
        itemsByOrder.set(r.orderId, arr);
      }
    }
    return c.json(list.map((o) => ({ ...o, itemsPreview: itemsByOrder.get(o.id) ?? [] })));
  })
  .get("/counts", async (c) => {
    const db = c.var.db;
    const scope = campaignFilter(c.req.query("campaignId"));
    const [byStatus, cancelled, unpaid] = await Promise.all([
      db
        .select({ status: orders.status, n: count() })
        .from(orders)
        .where(and(scope, isNull(orders.cancelledAt)))
        .groupBy(orders.status),
      db
        .select({ n: count() })
        .from(orders)
        .where(and(scope, isNotNull(orders.cancelledAt))),
      db
        .select({ n: count() })
        .from(orders)
        .where(and(scope, isNull(orders.cancelledAt), eq(orders.paymentStatus, "unpaid"))),
    ]);
    const result = { pending: 0, preparing: 0, ready: 0, delivered: 0, cancelled: cancelled[0].n, unpaid: unpaid[0].n };
    for (const r of byStatus) result[r.status] = r.n;
    return c.json(result);
  })
  /** Hạn mức đã dùng của khách trong 1 đợt (để cảnh báo trên form admin). */
  .get("/usage", async (c) => {
    const campaignId = parseId(c.req.query("campaignId") ?? "");
    const customerId = parseId(c.req.query("customerId") ?? "");
    const excludeOrderId = parseId(c.req.query("excludeOrderId") ?? "") ?? undefined;
    if (!campaignId || !customerId) return c.json({ error: "Thiếu campaignId hoặc customerId" }, 400);
    return c.json(await getAccountCampaignUsage(c.var.db, campaignId, customerId, excludeOrderId));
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
    const [customer, campaign] = await Promise.all([
      db.select({ id: customers.id, socialName: customers.socialName }).from(customers).where(eq(customers.id, input.customerId)).get(),
      findCampaign(db, input.campaignId),
    ]);
    if (!customer) throw new BusinessError("Không tìm thấy khách hàng", 404);
    if (!campaign) throw new BusinessError("Không tìm thấy đợt bán", 404);

    const now = Date.now();
    const productMap = await loadProducts(
      db,
      input.items.map((l) => l.productId),
      campaign.id,
    );
    const { items } = resolveItems(
      [],
      input.items.map(({ itemId: _, ...l }) => l),
      productMap,
      now,
    );

    const incomingLines = items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, kind: i.productKind }));
    const existingUsage = await getAccountCampaignUsage(db, campaign.id, input.customerId);
    const ruleCheck = evaluatePurchaseRules(existingUsage, incomingLines, customer.socialName);
    if (!ruleCheck.ok && !input.overrideLimit) {
      return purchaseLimitResponse(c, ruleCheck);
    }

    const totals = calcTotals(items, input.feeMode, input.feeRate, input.shippingFee);
    // Đơn admin tạo từ inbox coi như đã xác nhận
    const order = await insertOrderWithNumber(db, {
      campaignId: campaign.id,
      customerId: input.customerId,
      source: "admin",
      status: "preparing",
      fulfillment: input.fulfillment,
      ...deliveryValues(input),
      shippingFee: input.shippingFee,
      feeMode: input.feeMode,
      feeRate: input.feeRate,
      feeAmount: totals.feeAmount,
      discountAmount: totals.discountAmount,
      subtotal: totals.subtotal,
      total: totals.total,
      noteInternal: input.noteInternal,
      createdAt: now,
      confirmedAt: now,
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

    const currentCustomer = await db
      .select({ id: customers.id, socialName: customers.socialName })
      .from(customers)
      .where(eq(customers.id, order.customerId))
      .get();
    let newCustomer: { id: number; socialName: string } | undefined;
    if (input.customerId !== order.customerId) {
      newCustomer = await db
        .select({ id: customers.id, socialName: customers.socialName })
        .from(customers)
        .where(eq(customers.id, input.customerId))
        .get();
      if (!newCustomer) throw new BusinessError("Không tìm thấy khách hàng", 404);
    }

    const productMap = await loadProducts(
      db,
      input.items.filter((l) => !l.itemId).map((l) => l.productId),
      order.campaignId,
    );
    const { items, removedIds, addedQuantity } = resolveItems(existing, input.items, productMap, now);
    const outcome = evaluateItemUpdate(order, items, addedQuantity, input.feeMode, input.feeRate, input.shippingFee);

    const targetSocialName = newCustomer?.socialName ?? currentCustomer?.socialName;
    const incomingLines = items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, kind: i.productKind }));
    const existingUsage = await getAccountCampaignUsage(db, order.campaignId, input.customerId, { excludeOrderId: order.id });
    const ruleCheck = evaluatePurchaseRules(existingUsage, incomingLines, targetSocialName);
    if (!ruleCheck.ok && !input.overrideLimit) {
      return purchaseLimitResponse(c, ruleCheck);
    }

    const delivery = deliveryValues(input);

    const events: EventDraft[] = [];
    if (newCustomer) {
      events.push({ action: "customer", fromValue: currentCustomer?.socialName ?? null, toValue: newCustomer.socialName });
    }
    const itemChanges = describeItemChanges(existing, items);
    if (itemChanges) events.push({ action: "items", fromValue: null, toValue: itemChanges });
    if (input.fulfillment !== order.fulfillment) events.push({ action: "fulfillment", fromValue: order.fulfillment, toValue: input.fulfillment });
    const shipChanged =
      delivery.recipientName !== order.recipientName ||
      delivery.recipientPhone !== order.recipientPhone ||
      delivery.recipientAddress !== order.recipientAddress;
    if (shipChanged && input.fulfillment === "sg_ship") events.push({ action: "ship_info", fromValue: null, toValue: FULFILLMENT_LABEL.sg_ship });
    if (input.shippingFee !== order.shippingFee) {
      events.push({ action: "shipping_fee", fromValue: order.shippingFee?.toString() ?? null, toValue: input.shippingFee?.toString() ?? null });
    }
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
          customerId: input.customerId,
          fulfillment: input.fulfillment,
          ...delivery,
          shippingFee: input.shippingFee,
          feeMode: input.feeMode,
          feeRate: input.feeRate,
          feeAmount: outcome.feeAmount,
          discountAmount: outcome.discountAmount,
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
    const input = c.req.valid("json");
    const now = Date.now();
    const { patch, events } = applyStateChange(order, input, now);

    if (order.cancelledAt !== null && input.cancelled === false) {
      const [items, customer, existingUsage] = await Promise.all([
        loadItemRows(db, order.id),
        db.select({ socialName: customers.socialName }).from(customers).where(eq(customers.id, order.customerId)).get(),
        getAccountCampaignUsage(db, order.campaignId, order.customerId, { excludeOrderId: order.id }),
      ]);
      const incomingLines = items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, kind: i.productKind }));
      const ruleCheck = evaluatePurchaseRules(existingUsage, incomingLines, customer?.socialName);
      if (!ruleCheck.ok && !input.overrideLimit) {
        return purchaseLimitResponse(c, ruleCheck);
      }
    }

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
    // Phí ship (nếu có) giữ ở đơn gốc
    const keepTotals = calcTotals(staying, order.feeMode, order.feeRate, order.shippingFee, order.discountAmount);
    const newTotals = calcTotals(moving, order.feeMode, order.feeRate);
    const created = await insertOrderWithNumber(db, {
      campaignId: order.campaignId,
      customerId: order.customerId,
      source: order.source,
      status: order.status === "pending" ? "pending" : "preparing",
      fulfillment: order.fulfillment,
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      recipientAddress: order.recipientAddress,
      feeMode: order.feeMode,
      feeRate: order.feeRate,
      feeAmount: newTotals.feeAmount,
      discountAmount: newTotals.discountAmount,
      subtotal: newTotals.subtotal,
      total: newTotals.total,
      createdAt: now,
      confirmedAt: order.status === "pending" ? null : now,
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
        .set({
          feeAmount: keepTotals.feeAmount,
          discountAmount: keepTotals.discountAmount,
          subtotal: keepTotals.subtotal,
          total: keepTotals.total,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id)),
      db.insert(orderEvents).values([
        ...eventRows(order.id, c.var.actor, [{ action: "split_out", fromValue: null, toValue: `${created.code}: ${movedText}` }], now),
        ...eventRows(created.id, c.var.actor, [{ action: "split_in", fromValue: String(order.code), toValue: movedText }], now),
      ]),
    ]);
    return c.json({ original: await findOrderDetail(db, order.id), created: await findOrderDetail(db, created.id) }, 201);
  });
