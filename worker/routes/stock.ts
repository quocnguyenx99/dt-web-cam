import { asc, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { STOCK_LOCATIONS } from "../../shared/constants";
import { stockMoveSchema, stockTransferSchema } from "../../shared/schemas";
import type { StockReport } from "../../shared/types";
import { orderItems, orders, products, stockMoves } from "../db/schema";
import { type DB, findCampaign } from "../lib/db";
import { BusinessError } from "../lib/order-logic";
import { computeStock, findPackableOrders } from "../lib/stock-logic";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

async function requireProduct(db: DB, campaignId: number, productId: number) {
  const p = await db.select({ campaignId: products.campaignId }).from(products).where(eq(products.id, productId)).get();
  if (!p || p.campaignId !== campaignId) throw new BusinessError("Món không thuộc đợt này", 400);
}

export const stockRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const campaignId = parseId(c.req.query("campaignId") ?? "");
    const db = c.var.db;
    if (!(await findCampaign(db, campaignId))) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const id = campaignId as number;

    const [productRows, lineRows, moveRows] = await Promise.all([
      db
        .select()
        .from(products)
        .where(eq(products.campaignId, id))
        .orderBy(asc(products.collection), asc(products.name), asc(products.id)),
      db
        .select({
          orderId: orders.id,
          productId: orderItems.productId,
          quantity: orderItems.quantity,
          fulfillment: orders.fulfillment,
          status: orders.status,
          cancelledAt: orders.cancelledAt,
          confirmedAt: orders.confirmedAt,
          createdAt: orders.createdAt,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(eq(orders.campaignId, id)),
      db.select().from(stockMoves).where(eq(stockMoves.campaignId, id)).orderBy(desc(stockMoves.id)),
    ]);

    const lines = lineRows.map((l) => ({
      orderId: l.orderId,
      productId: l.productId,
      quantity: l.quantity,
      fulfillment: l.fulfillment,
      status: l.status,
      cancelled: l.cancelledAt !== null,
      priority: l.confirmedAt ?? l.createdAt,
    }));
    const figures = computeStock(
      productRows.map((p) => p.id),
      lines,
      moveRows,
    );
    return c.json<StockReport>({
      rows: productRows.map((p) => ({
        productId: p.id,
        name: p.name,
        variant: p.variant,
        collection: p.collection,
        imageKey: p.imageKey,
        isActive: p.isActive,
        byLocation: figures.get(p.id)!,
      })),
      moves: moveRows.slice(0, 100).map(({ campaignId: _, ...m }) => m),
      packableOrderIds: findPackableOrders(lines, moveRows),
    });
  })
  /** Nhập hàng (hoặc bớt khi số âm) vào 1 nơi. */
  .post("/moves", validate("json", stockMoveSchema), async (c) => {
    const input = c.req.valid("json");
    await requireProduct(c.var.db, input.campaignId, input.productId);
    const row = await c.var.db
      .insert(stockMoves)
      .values({ ...input, kind: input.quantity > 0 ? "purchase" : "adjust", actor: c.var.actor, createdAt: Date.now() })
      .returning()
      .get();
    return c.json(row, 201);
  })
  /** Chuyển hàng giữa Kho và Tại concert: 2 dòng cùng groupId. */
  .post("/transfer", validate("json", stockTransferSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.var.db;
    await requireProduct(db, input.campaignId, input.productId);
    const to = STOCK_LOCATIONS.find((l) => l !== input.from)!;
    const groupId = crypto.randomUUID();
    const base = { campaignId: input.campaignId, productId: input.productId, kind: "transfer" as const, groupId, actor: c.var.actor, createdAt: Date.now() };
    await db.insert(stockMoves).values([
      { ...base, location: input.from, quantity: -input.quantity },
      { ...base, location: to, quantity: input.quantity },
    ]);
    return c.json({ ok: true, groupId }, 201);
  })
  /** Hoàn tác 1 lần nhập / chuyển (chuyển hàng xoá cả 2 dòng). */
  .delete("/moves/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    const db = c.var.db;
    const row = id ? await db.select().from(stockMoves).where(eq(stockMoves.id, id)).get() : undefined;
    if (!row) return c.json({ error: "Không tìm thấy lần nhập hàng" }, 404);
    await db.delete(stockMoves).where(row.groupId ? eq(stockMoves.groupId, row.groupId) : eq(stockMoves.id, row.id));
    return c.json({ ok: true });
  });
