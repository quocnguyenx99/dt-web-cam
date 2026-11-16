import { count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { campaignInputSchema } from "../../shared/schemas";
import type { CampaignWithCounts } from "../../shared/types";
import { campaigns, orders, products } from "../db/schema";
import { isImageInUse } from "../lib/db";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

export const campaignRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const db = c.var.db;
    const [rows, productCounts, orderCounts] = await Promise.all([
      db.select().from(campaigns).orderBy(desc(campaigns.id)),
      db.select({ id: products.campaignId, n: count() }).from(products).groupBy(products.campaignId),
      db.select({ id: orders.campaignId, n: count() }).from(orders).groupBy(orders.campaignId),
    ]);
    const pc = new Map(productCounts.map((r) => [r.id, r.n]));
    const oc = new Map(orderCounts.map((r) => [r.id, r.n]));
    return c.json<CampaignWithCounts[]>(rows.map((r) => ({ ...r, productCount: pc.get(r.id) ?? 0, orderCount: oc.get(r.id) ?? 0 })));
  })
  .post("/", validate("json", campaignInputSchema), async (c) => {
    const { copyFromCampaignId, ...input } = c.req.valid("json");
    const db = c.var.db;
    const row = await db.insert(campaigns).values(input).returning().get();
    if (copyFromCampaignId) {
      const source = await db.select().from(products).where(eq(products.campaignId, copyFromCampaignId));
      if (source.length) {
        await db.insert(products).values(
          source.map(({ id: _id, createdAt: _c, updatedAt: _u, ...p }) => ({ ...p, campaignId: row.id })),
        );
      }
    }
    return c.json(row, 201);
  })
  .put("/:id", validate("json", campaignInputSchema), async (c) => {
    const id = parseId(c.req.param("id"));
    const db = c.var.db;
    const current = id ? await db.select().from(campaigns).where(eq(campaigns.id, id)).get() : undefined;
    if (!current) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const { copyFromCampaignId: _, ...input } = c.req.valid("json");
    const row = await db
      .update(campaigns)
      .set({ ...input, updatedAt: Date.now() })
      .where(eq(campaigns.id, current.id))
      .returning()
      .get();
    const oldImage = current.pickupImageKey;
    if (oldImage && oldImage !== row.pickupImageKey && !(await isImageInUse(db, oldImage))) await c.env.IMAGES.delete(oldImage);
    return c.json(row);
  })
  .delete("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const db = c.var.db;
    const [{ n }] = await db.select({ n: count() }).from(orders).where(eq(orders.campaignId, id));
    if (n > 0) return c.json({ error: "Đợt đã có đơn, không xoá được. Hãy đóng nhận đơn thay vì xoá." }, 409);
    await db.batch([db.delete(products).where(eq(products.campaignId, id)), db.delete(campaigns).where(eq(campaigns.id, id))]);
    return c.json({ ok: true });
  });
