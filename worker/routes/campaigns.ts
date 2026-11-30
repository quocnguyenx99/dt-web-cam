import { count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { campaignInputSchema } from "../../shared/schemas";
import type { CampaignWithCounts } from "../../shared/types";
import { campaignPickupPhotos, campaigns, orders, products, restockBatches, stockMoves } from "../db/schema";
import { findCampaignPickupPhotos, isImageInUse } from "../lib/db";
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
    const photos = await findCampaignPickupPhotos(
      db,
      rows.map((r) => r.id),
    );
    const pc = new Map(productCounts.map((r) => [r.id, r.n]));
    const oc = new Map(orderCounts.map((r) => [r.id, r.n]));
    return c.json<CampaignWithCounts[]>(
      rows.map((r) => ({
        ...r,
        pickupPhotos: photos.get(r.id) ?? [],
        productCount: pc.get(r.id) ?? 0,
        orderCount: oc.get(r.id) ?? 0,
      })),
    );
  })
  .post("/", validate("json", campaignInputSchema), async (c) => {
    const { copyFromCampaignId, pickupPhotos, ...input } = c.req.valid("json");
    const db = c.var.db;
    const pickupImageKey = pickupPhotos !== undefined ? (pickupPhotos[0]?.imageKey ?? null) : input.pickupImageKey;
    const row = await db.insert(campaigns).values({ ...input, pickupImageKey }).returning().get();
    if (pickupPhotos?.length) {
      await db.insert(campaignPickupPhotos).values(
        pickupPhotos.map((p, idx) => ({
          campaignId: row.id,
          imageKey: p.imageKey,
          caption: p.caption ?? null,
          sortOrder: idx,
        })),
      );
    }
    if (copyFromCampaignId) {
      const source = await db.select().from(products).where(eq(products.campaignId, copyFromCampaignId));
      if (source.length) {
        await db.insert(products).values(
          source.map(({ id: _id, createdAt: _c, updatedAt: _u, ...p }) => ({ ...p, campaignId: row.id })),
        );
      }
    }
    const photos = (await findCampaignPickupPhotos(db, [row.id])).get(row.id) ?? [];
    return c.json({ ...row, pickupPhotos: photos }, 201);
  })
  .put("/:id", validate("json", campaignInputSchema), async (c) => {
    const id = parseId(c.req.param("id"));
    const db = c.var.db;
    const current = id ? await db.select().from(campaigns).where(eq(campaigns.id, id)).get() : undefined;
    if (!current) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const { copyFromCampaignId: _, pickupPhotos, ...input } = c.req.valid("json");

    const oldPhotos = pickupPhotos !== undefined ? ((await findCampaignPickupPhotos(db, [current.id])).get(current.id) ?? []) : [];
    const pickupImageKey = pickupPhotos !== undefined ? (pickupPhotos[0]?.imageKey ?? null) : input.pickupImageKey;

    const updateCampaign = db
      .update(campaigns)
      .set({ ...input, pickupImageKey, updatedAt: Date.now() })
      .where(eq(campaigns.id, current.id))
      .returning();

    let row: typeof campaigns.$inferSelect | undefined;
    if (pickupPhotos !== undefined) {
      const deletePhotos = db.delete(campaignPickupPhotos).where(eq(campaignPickupPhotos.campaignId, current.id));
      if (pickupPhotos.length) {
        const insertPhotos = db.insert(campaignPickupPhotos).values(
          pickupPhotos.map((p, idx) => ({
            campaignId: current.id,
            imageKey: p.imageKey,
            caption: p.caption ?? null,
            sortOrder: idx,
          })),
        );
        const [updatedRows] = await db.batch([updateCampaign, deletePhotos, insertPhotos]);
        row = updatedRows[0];
      } else {
        const [updatedRows] = await db.batch([updateCampaign, deletePhotos]);
        row = updatedRows[0];
      }
    } else {
      row = await updateCampaign.get();
    }
    if (!row) return c.json({ error: "Không tìm thấy đợt bán" }, 404);

    // Chỉ dọn ảnh R2 sau khi batch cập nhật DB đã thành công
    const keysToCheck = new Set<string>();
    if (current.pickupImageKey && current.pickupImageKey !== row.pickupImageKey) keysToCheck.add(current.pickupImageKey);
    const nextPhotoKeys = new Set((pickupPhotos ?? []).map((p) => p.imageKey));
    for (const old of oldPhotos) {
      if (!nextPhotoKeys.has(old.imageKey)) keysToCheck.add(old.imageKey);
    }
    for (const key of keysToCheck) {
      if (!(await isImageInUse(db, key))) await c.env.IMAGES.delete(key);
    }

    const photos = (await findCampaignPickupPhotos(db, [current.id])).get(current.id) ?? [];
    return c.json({ ...row, pickupPhotos: photos });
  })
  .delete("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const db = c.var.db;
    const [{ n }] = await db.select({ n: count() }).from(orders).where(eq(orders.campaignId, id));
    if (n > 0) return c.json({ error: "Đợt đã có đơn, không xoá được. Hãy đóng nhận đơn thay vì xoá." }, 409);

    const current = await db.select().from(campaigns).where(eq(campaigns.id, id)).get();
    const oldPhotos = (await findCampaignPickupPhotos(db, [id])).get(id) ?? [];
    await db.batch([
      db.delete(restockBatches).where(eq(restockBatches.campaignId, id)),
      db.delete(stockMoves).where(eq(stockMoves.campaignId, id)),
      db.delete(products).where(eq(products.campaignId, id)),
      db.delete(campaigns).where(eq(campaigns.id, id)),
    ]);

    const keys = new Set<string>(oldPhotos.map((p) => p.imageKey));
    if (current?.pickupImageKey) keys.add(current.pickupImageKey);
    for (const key of keys) {
      if (!(await isImageInUse(db, key))) await c.env.IMAGES.delete(key);
    }
    return c.json({ ok: true });
  });
