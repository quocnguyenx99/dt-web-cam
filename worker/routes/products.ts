import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { productInputSchema } from "../../shared/schemas";
import { orderItems, products, restockItems, stockMoves } from "../db/schema";
import { findCampaign, isImageInUse, toProduct } from "../lib/db";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

export const PRODUCT_DELETE_BLOCKED_MESSAGE =
  "Món này đã có đơn/nhập kho, không xoá được — hãy bật Hết hàng hoặc ẩn món";

async function deleteImageIfUnused(c: { var: AppEnv["Variables"]; env: Env }, key: string | null) {
  if (key && !(await isImageInUse(c.var.db, key))) await c.env.IMAGES.delete(key);
}

export const productRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const campaignId = parseId(c.req.query("campaignId") ?? "");
    const rows = await c.var.db
      .select()
      .from(products)
      .where(campaignId ? eq(products.campaignId, campaignId) : undefined)
      .orderBy(asc(products.collection), asc(products.name), asc(products.id));
    return c.json(rows.map(toProduct));
  })
  .post("/", validate("json", productInputSchema), async (c) => {
    const input = c.req.valid("json");
    if (!(await findCampaign(c.var.db, input.campaignId))) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const row = await c.var.db.insert(products).values(input).returning().get();
    return c.json(toProduct(row), 201);
  })
  .put("/:id", validate("json", productInputSchema), async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);
    const db = c.var.db;
    const current = await db.select().from(products).where(eq(products.id, id)).get();
    if (!current) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);

    // Món không chuyển sang đợt khác được (số liệu kho gắn theo đợt)
    const row = await db
      .update(products)
      .set({ ...c.req.valid("json"), campaignId: current.campaignId, updatedAt: Date.now() })
      .where(eq(products.id, id))
      .returning()
      .get();
    if (current.imageKey !== row.imageKey) await deleteImageIfUnused(c, current.imageKey);
    return c.json(toProduct(row));
  })
  .delete("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);
    const db = c.var.db;
    const current = await db.select().from(products).where(eq(products.id, id)).get();
    if (!current) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);

    const [usedInOrder, usedInRestock, usedInStockMove] = await Promise.all([
      db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.productId, id)).limit(1),
      db.select({ id: restockItems.id }).from(restockItems).where(eq(restockItems.productId, id)).limit(1),
      db.select({ id: stockMoves.id }).from(stockMoves).where(eq(stockMoves.productId, id)).limit(1),
    ]);
    if (usedInOrder.length > 0 || usedInRestock.length > 0 || usedInStockMove.length > 0) {
      return c.json({ error: PRODUCT_DELETE_BLOCKED_MESSAGE }, 409);
    }

    const row = await db.delete(products).where(eq(products.id, id)).returning().get();
    if (!row) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);
    await deleteImageIfUnused(c, row.imageKey);
    return c.json({ ok: true });
  });
