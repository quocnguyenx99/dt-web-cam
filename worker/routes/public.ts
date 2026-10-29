import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { normalizeName } from "../../shared/normalize";
import { lookupSchema } from "../../shared/schemas";
import type { PublicLookupResult, PublicShopInfo } from "../../shared/types";
import { customers, orders } from "../db/schema";
import { findOrderItems, findOrderSummaries, getSettings } from "../lib/db";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

export const publicRoutes = new Hono<AppEnv>()
  .get("/shop", async (c) => {
    const s = await getSettings(c.var.db);
    return c.json<PublicShopInfo>({ shopName: s.shopName, contactUrl: s.contactUrl, contactNote: s.contactNote });
  })
  .post("/lookup", validate("json", lookupSchema), async (c) => {
    const ip = c.req.header("cf-connecting-ip") ?? "local";
    const { success } = await c.env.LOOKUP_LIMITER.limit({ key: ip });
    if (!success) return c.json({ error: "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại" }, 429);

    const db = c.var.db;
    const customer = await db
      .select()
      .from(customers)
      .where(eq(customers.nameNormalized, normalizeName(c.req.valid("json").name)))
      .get();
    if (!customer) return c.json({ error: "Không tìm thấy đơn hàng với tên này" }, 404);

    const summaries = await findOrderSummaries(db, eq(orders.customerId, customer.id), "desc", 100);
    const items = await findOrderItems(
      db,
      summaries.map((o) => o.id),
    );
    return c.json<PublicLookupResult>({
      socialName: customer.socialName,
      orders: summaries.map((o) => ({
        code: o.code,
        status: o.status,
        cancelled: o.cancelledAt !== null,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        paidAmount: o.paidAmount,
        feeAmount: o.feeAmount,
        subtotal: o.subtotal,
        total: o.total,
        createdAt: o.createdAt,
        readyAt: o.readyAt,
        deliveredAt: o.deliveredAt,
        items: (items.get(o.id) ?? []).map((i) => ({
          name: i.name,
          imageKey: i.imageKey,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          lineTotal: i.lineTotal,
        })),
      })),
    });
  });
