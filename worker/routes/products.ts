import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { productInputSchema } from "../../shared/schemas";
import { products } from "../db/schema";
import { findCampaign, isImageInUse, toProduct } from "../lib/db";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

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
    const row = await c.var.db.delete(products).where(eq(products.id, id)).returning().get();
    if (!row) return c.json({ error: "Không tìm thấy sản phẩm" }, 404);
    await deleteImageIfUnused(c, row.imageKey);
    return c.json({ ok: true });
  });
