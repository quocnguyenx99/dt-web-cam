import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { restockBatchInputSchema, restockBatchUpdateSchema } from "../../shared/schemas";
import type { RestockBatch, RestockBatchItem, StockReport } from "../../shared/types";
import { orderItems, orders, products, restockBatches, restockItems, stockMoves } from "../db/schema";
import { type DB, findCampaign } from "../lib/db";
import { BusinessError } from "../lib/order-logic";
import { computeCombinedStock, findCombinedPackableOrders } from "../lib/stock-logic";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

async function requireCampaignProducts(db: DB, campaignId: number, productIds: number[]) {
  const uniqueIds = [...new Set(productIds)];
  const found = await db
    .select({
      id: products.id,
      campaignId: products.campaignId,
      name: products.name,
      variant: products.variant,
      imageKey: products.imageKey,
    })
    .from(products)
    .where(and(eq(products.campaignId, campaignId), inArray(products.id, uniqueIds)));

  if (found.length !== uniqueIds.length) {
    throw new BusinessError("Có món không thuộc đợt bán này", 400);
  }
  return new Map(found.map((p) => [p.id, p]));
}

/** Tạo lần nhập hàng với batchNumber = max + 1 theo đợt, thử lại nếu bị trùng do tạo đồng thời. */
async function insertRestockBatchWithNumber(
  db: DB,
  values: { campaignId: number; note: string | null; actor: string | null; createdAt: number },
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db
        .insert(restockBatches)
        .values({
          ...values,
          batchNumber: sql`(select coalesce(max(${restockBatches.batchNumber}), 0) + 1 from ${restockBatches} where ${restockBatches.campaignId} = ${values.campaignId})`,
        })
        .returning()
        .get();
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  throw new Error("Không tạo được số lần nhập hàng");
}

async function loadBatchDetail(db: DB, batchId: number): Promise<RestockBatch | null> {
  const batch = await db.select().from(restockBatches).where(eq(restockBatches.id, batchId)).get();
  if (!batch) return null;

  const itemRows = await db
    .select({
      id: restockItems.id,
      productId: restockItems.productId,
      quantity: restockItems.quantity,
      name: products.name,
      variant: products.variant,
      imageKey: products.imageKey,
    })
    .from(restockItems)
    .innerJoin(products, eq(products.id, restockItems.productId))
    .where(eq(restockItems.batchId, batchId))
    .orderBy(asc(restockItems.id));

  const items: RestockBatchItem[] = itemRows.map((i) => ({
    id: i.id,
    productId: i.productId,
    name: i.name,
    variant: i.variant,
    imageKey: i.imageKey,
    quantity: i.quantity,
  }));

  return {
    id: batch.id,
    campaignId: batch.campaignId,
    batchNumber: batch.batchNumber,
    note: batch.note,
    actor: batch.actor,
    createdAt: batch.createdAt,
    itemCount: items.length,
    totalQuantity: items.reduce((s, i) => s + i.quantity, 0),
    items,
  };
}

export const stockRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const campaignId = parseId(c.req.query("campaignId") ?? "");
    const db = c.var.db;
    if (!(await findCampaign(db, campaignId))) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const id = campaignId as number;

    const [productRows, orderCountRow, lineRows, batchRows, legacyMoveRows] = await Promise.all([
      db
        .select()
        .from(products)
        .where(eq(products.campaignId, id))
        .orderBy(asc(products.collection), asc(products.name), asc(products.id)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(orders)
        .where(and(eq(orders.campaignId, id), isNull(orders.cancelledAt)))
        .get(),
      db
        .select({
          orderId: orders.id,
          productId: orderItems.productId,
          quantity: orderItems.quantity,
          status: orders.status,
          cancelledAt: orders.cancelledAt,
          confirmedAt: orders.confirmedAt,
          createdAt: orders.createdAt,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(eq(orders.campaignId, id)),
      db
        .select()
        .from(restockBatches)
        .where(eq(restockBatches.campaignId, id))
        .orderBy(desc(restockBatches.batchNumber), desc(restockBatches.id)),
      db.select({ productId: stockMoves.productId, quantity: stockMoves.quantity }).from(stockMoves).where(eq(stockMoves.campaignId, id)),
    ]);

    const batchIds = batchRows.map((b) => b.id);
    const batchItemRows = batchIds.length
      ? await db
          .select()
          .from(restockItems)
          .where(inArray(restockItems.batchId, batchIds))
          .orderBy(asc(restockItems.id))
      : [];

    const productById = new Map(productRows.map((p) => [p.id, p]));
    const itemsByBatch = new Map<number, RestockBatchItem[]>();
    for (const item of batchItemRows) {
      const p = productById.get(item.productId);
      const list = itemsByBatch.get(item.batchId) ?? [];
      list.push({
        id: item.id,
        productId: item.productId,
        name: p?.name ?? "Sản phẩm đã xoá",
        variant: p?.variant ?? null,
        imageKey: p?.imageKey ?? null,
        quantity: item.quantity,
      });
      itemsByBatch.set(item.batchId, list);
    }

    const batches: RestockBatch[] = batchRows.map((b) => {
      const items = itemsByBatch.get(b.id) ?? [];
      return {
        id: b.id,
        campaignId: b.campaignId,
        batchNumber: b.batchNumber,
        note: b.note,
        actor: b.actor,
        createdAt: b.createdAt,
        itemCount: items.length,
        totalQuantity: items.reduce((s, i) => s + i.quantity, 0),
        items,
      };
    });

    const lines = lineRows.map((l) => ({
      orderId: l.orderId,
      productId: l.productId,
      quantity: l.quantity,
      status: l.status,
      cancelled: l.cancelledAt !== null,
      priority: l.confirmedAt ?? l.createdAt,
    }));

    const restockLines = batchItemRows.map((i) => ({ productId: i.productId, quantity: i.quantity }));
    const activeOrderCount = Number(orderCountRow?.count ?? 0);
    const computed = computeCombinedStock(
      productRows.map((p) => p.id),
      activeOrderCount,
      lines,
      restockLines,
      legacyMoveRows,
    );

    return c.json<StockReport>({
      summary: computed.summary,
      rows: productRows.map((p) => {
        const fig = computed.byProduct.get(p.id)!;
        return {
          productId: p.id,
          name: p.name,
          variant: p.variant,
          kind: p.kind,
          collection: p.collection,
          imageKey: p.imageKey,
          isActive: p.isActive,
          soldOut: p.soldOut,
          need: fig.need,
          bought: fig.bought,
          missing: fig.missing,
          surplus: fig.surplus,
        };
      }),
      batches,
      legacyMovedTotal: computed.legacyMovedTotal,
      packableOrderIds: findCombinedPackableOrders(lines, restockLines, legacyMoveRows),
    });
  })
  /** Tạo lần nhập hàng mới (tự đánh số Lần 1, Lần 2… theo đợt). */
  .post("/batches", validate("json", restockBatchInputSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.var.db;
    if (!(await findCampaign(db, input.campaignId))) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    await requireCampaignProducts(
      db,
      input.campaignId,
      input.items.map((i) => i.productId),
    );

    const createdAt = input.createdAt ?? Date.now();
    const inserted = await insertRestockBatchWithNumber(db, {
      campaignId: input.campaignId,
      note: input.note ?? null,
      actor: c.var.actor,
      createdAt,
    });

    try {
      await db.insert(restockItems).values(
        input.items.map((i) => ({
          batchId: inserted.id,
          productId: i.productId,
          quantity: i.quantity,
        })),
      );
    } catch (err) {
      await db.delete(restockBatches).where(eq(restockBatches.id, inserted.id));
      throw err;
    }

    const detail = await loadBatchDetail(db, inserted.id);
    return c.json(detail, 201);
  })
  /** Sửa lần nhập hàng: cập nhật ngày, ghi chú và thay thế danh sách món. */
  .put("/batches/:id", validate("json", restockBatchUpdateSchema), async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Mã lần nhập không hợp lệ" }, 400);
    const input = c.req.valid("json");
    const db = c.var.db;

    const existing = await db.select().from(restockBatches).where(eq(restockBatches.id, id)).get();
    if (!existing) return c.json({ error: "Không tìm thấy lần nhập hàng" }, 404);

    await requireCampaignProducts(
      db,
      existing.campaignId,
      input.items.map((i) => i.productId),
    );

    const nextCreatedAt = input.createdAt ?? existing.createdAt;
    await db.batch([
      db
        .update(restockBatches)
        .set({ note: input.note ?? null, createdAt: nextCreatedAt })
        .where(eq(restockBatches.id, id)),
      db.delete(restockItems).where(eq(restockItems.batchId, id)),
      db.insert(restockItems).values(
        input.items.map((i) => ({
          batchId: id,
          productId: i.productId,
          quantity: i.quantity,
        })),
      ),
    ]);

    const detail = await loadBatchDetail(db, id);
    return c.json(detail);
  })
  /** Xoá lần nhập hàng (cascade xoá các dòng món trong lần nhập). */
  .delete("/batches/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Mã lần nhập không hợp lệ" }, 400);
    const db = c.var.db;
    const existing = await db.select({ id: restockBatches.id }).from(restockBatches).where(eq(restockBatches.id, id)).get();
    if (!existing) return c.json({ error: "Không tìm thấy lần nhập hàng" }, 404);
    await db.delete(restockBatches).where(eq(restockBatches.id, id));
    return c.json({ ok: true });
  });
