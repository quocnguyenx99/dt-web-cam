import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { cleanDisplayName, normalizeName } from "../../shared/normalize";
import { calcTotals } from "../../shared/pricing";
import { lookupSchema, publicOrderSchema, trackSchema } from "../../shared/schemas";
import type {
  OrderItem,
  OrderSummary,
  PublicCampaign,
  PublicLookupResult,
  PublicOrder,
  PublicOrderCreated,
  PublicProduct,
  PublicShopInfo,
} from "../../shared/types";
import { campaigns, customers, orderEvents, orderItems, orders, products } from "../db/schema";
import { type DB, eventRows, findOrderItems, findOrderSummaries, getSettings, insertOrderWithNumber, itemInsertValues } from "../lib/db";
import { BusinessError, maskAddress, maskPhone, resolveItems } from "../lib/order-logic";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

function toPublicCampaign(row: typeof campaigns.$inferSelect): PublicCampaign {
  const { createdAt: _c, updatedAt: _u, ...rest } = row;
  return rest;
}

function toPublicOrder(o: OrderSummary, items: OrderItem[], campaignName: string): PublicOrder {
  return {
    code: o.code,
    campaignName,
    socialName: o.socialName,
    status: o.status,
    cancelled: o.cancelledAt !== null,
    fulfillment: o.fulfillment,
    recipientName: o.recipientName,
    recipientPhoneMasked: maskPhone(o.recipientPhone),
    recipientAddressMasked: maskAddress(o.recipientAddress),
    customerNote: o.customerNote,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    paidAmount: o.paidAmount,
    feeAmount: o.feeAmount,
    shippingFee: o.shippingFee,
    subtotal: o.subtotal,
    total: o.total,
    createdAt: o.createdAt,
    confirmedAt: o.confirmedAt,
    readyAt: o.readyAt,
    deliveredAt: o.deliveredAt,
    cancelledAt: o.cancelledAt,
    items: items.map((i) => ({ name: i.name, imageKey: i.imageKey, unitPrice: i.unitPrice, quantity: i.quantity, lineTotal: i.lineTotal })),
  };
}

async function publicOrders(db: DB, summaries: OrderSummary[]): Promise<PublicOrder[]> {
  if (!summaries.length) return [];
  const [items, names] = await Promise.all([
    findOrderItems(
      db,
      summaries.map((o) => o.id),
    ),
    db
      .select({ id: campaigns.id, name: campaigns.name })
      .from(campaigns)
      .where(
        inArray(
          campaigns.id,
          summaries.map((o) => o.campaignId),
        ),
      ),
  ]);
  const nameOf = new Map(names.map((c) => [c.id, c.name]));
  return summaries.map((o) => toPublicOrder(o, items.get(o.id) ?? [], nameOf.get(o.campaignId) ?? ""));
}

async function limited(c: Context<AppEnv>, limiter: RateLimit, message: string) {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const { success } = await limiter.limit({ key: ip });
  return success ? null : c.json({ error: message }, 429);
}

const NOT_FOUND = "Không tìm thấy đơn. Kiểm tra lại số đơn và tên social bạn đã dùng khi đặt.";

export const publicRoutes = new Hono<AppEnv>()
  .get("/shop", async (c) => {
    const s = await getSettings(c.var.db);
    return c.json<PublicShopInfo>({
      shopName: s.shopName,
      contactUrl: s.contactUrl,
      contactNote: s.contactNote,
      bankBin: s.bankBin,
      bankName: s.bankName,
      bankAccount: s.bankAccount,
      bankAccountName: s.bankAccountName,
      feeMode: s.feeMode,
      feeRate: s.feeRate,
    });
  })
  /** Đợt đang nhận đơn (mới nhất trước); không có đợt nào mở thì trả đợt gần nhất để khách vẫn xem được điểm nhận. */
  .get("/campaigns", async (c) => {
    const db = c.var.db;
    const open = await db.select().from(campaigns).where(eq(campaigns.isOpen, true)).orderBy(desc(campaigns.id));
    if (open.length) return c.json(open.map(toPublicCampaign));
    const latest = await db.select().from(campaigns).orderBy(desc(campaigns.id)).limit(1);
    return c.json(latest.map(toPublicCampaign));
  })
  .get("/campaigns/:id/products", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const rows = await c.var.db
      .select({
        id: products.id,
        name: products.name,
        collection: products.collection,
        variant: products.variant,
        price: products.price,
        imageKey: products.imageKey,
      })
      .from(products)
      .where(and(eq(products.campaignId, id), eq(products.isActive, true)))
      .orderBy(asc(products.collection), asc(products.name), asc(products.id));
    return c.json<PublicProduct[]>(rows);
  })
  .post("/orders", validate("json", publicOrderSchema), async (c) => {
    const blocked = await limited(c, c.env.ORDER_LIMITER, "Bạn đặt hàng quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const input = c.req.valid("json");
    const db = c.var.db;

    const campaign = await db.select().from(campaigns).where(eq(campaigns.id, input.campaignId)).get();
    if (!campaign) throw new BusinessError("Không tìm thấy đợt bán", 404);
    if (!campaign.isOpen) throw new BusinessError("Shop đã ngừng nhận đơn cho đợt này");

    const productRows = await db
      .select()
      .from(products)
      .where(
        and(
          inArray(
            products.id,
            input.items.map((i) => i.productId),
          ),
          eq(products.campaignId, campaign.id),
          eq(products.isActive, true),
        ),
      );
    const productMap = new Map(productRows.map((p) => [p.id, p]));
    if (input.items.some((i) => !productMap.has(i.productId))) {
      throw new BusinessError("Có món vừa hết hoặc ngừng bán, vui lòng tải lại trang và chọn lại", 409);
    }

    // Khớp khách theo tên đã chuẩn hoá, chưa có thì tạo mới (shop kiểm tra lại khi xác nhận)
    const socialName = cleanDisplayName(input.socialName);
    const nameNormalized = normalizeName(socialName);
    let customer = await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();
    if (!customer) {
      customer = await db
        .insert(customers)
        .values({ socialName, nameNormalized, platform: input.platform ?? null })
        .onConflictDoNothing()
        .returning()
        .get();
      customer ??= await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();
    }
    if (!customer) throw new Error("Không tạo được khách hàng");

    const settings = await getSettings(db);
    const now = Date.now();
    const { items } = resolveItems([], input.items, productMap, now);
    const totals = calcTotals(items, settings.feeMode, settings.feeRate);
    const ship = input.fulfillment === "sg_ship";
    const order = await insertOrderWithNumber(db, {
      campaignId: campaign.id,
      customerId: customer.id,
      source: "customer",
      status: "pending",
      fulfillment: input.fulfillment,
      recipientName: ship ? input.recipientName : null,
      recipientPhone: ship ? input.recipientPhone : null,
      recipientAddress: ship ? input.recipientAddress : null,
      customerNote: input.customerNote,
      feeMode: settings.feeMode,
      feeRate: settings.feeRate,
      feeAmount: totals.feeAmount,
      subtotal: totals.subtotal,
      total: totals.total,
      createdAt: now,
      updatedAt: now,
    });
    await db.batch([
      db.insert(orderItems).values(itemInsertValues(order.id, items)),
      db.insert(orderEvents).values(eventRows(order.id, "Khách tự đặt", [{ action: "create", fromValue: null, toValue: null }], now)),
    ]);
    return c.json<PublicOrderCreated>({ code: order.code, accessKey: order.accessKey }, 201);
  })
  /** Mở bill từ link (có mã ẩn ?k=). */
  .get("/orders/:code", async (c) => {
    const code = parseId(c.req.param("code"));
    const key = c.req.query("k") ?? "";
    if (!code || !key) return c.json({ error: NOT_FOUND }, 404);
    const db = c.var.db;
    const [summary] = await findOrderSummaries(db, and(eq(orders.code, code), eq(orders.accessKey, key)), "desc", 1);
    if (!summary) return c.json({ error: NOT_FOUND }, 404);
    const [order] = await publicOrders(db, [summary]);
    return c.json(order);
  })
  /** Tra 1 đơn bằng số đơn + social name. */
  .post("/track", validate("json", trackSchema), async (c) => {
    const blocked = await limited(c, c.env.LOOKUP_LIMITER, "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const { code, name } = c.req.valid("json");
    const db = c.var.db;
    const [summary] = await findOrderSummaries(
      db,
      and(eq(orders.code, code), eq(customers.nameNormalized, normalizeName(name))),
      "desc",
      1,
    );
    if (!summary) return c.json({ error: NOT_FOUND }, 404);
    const [order] = await publicOrders(db, [summary]);
    return c.json({ order, accessKey: summary.accessKey });
  })
  /** Tra tất cả đơn bằng social name. */
  .post("/lookup", validate("json", lookupSchema), async (c) => {
    const blocked = await limited(c, c.env.LOOKUP_LIMITER, "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const db = c.var.db;
    const customer = await db
      .select()
      .from(customers)
      .where(eq(customers.nameNormalized, normalizeName(c.req.valid("json").name)))
      .get();
    if (!customer) return c.json({ error: "Không tìm thấy đơn hàng với tên này" }, 404);

    const summaries = await findOrderSummaries(db, eq(orders.customerId, customer.id), "desc", 100);
    return c.json<PublicLookupResult>({ socialName: customer.socialName, orders: await publicOrders(db, summaries) });
  });
