import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { cleanDisplayName, normalizeName } from "../../shared/normalize";
import { calcTotals } from "../../shared/pricing";
import { EMPTY_PURCHASE_USAGE, evaluatePurchaseRules, getLimitsForBoxState } from "../../shared/purchase-rules";
import { lookupSchema, publicOrderSchema, trackSchema } from "../../shared/schemas";
import type {
  CampaignPickupPhoto,
  OrderItem,
  OrderSummary,
  PublicCampaign,
  PublicLookupResult,
  PublicOrder,
  PublicOrderCreated,
  PublicProduct,
  PublicPurchaseUsage,
  PublicShopInfo,
  PublicTrackResult,
} from "../../shared/types";
import { campaigns, customers, orderEvents, orders, products } from "../db/schema";
import {
  type DB,
  eventRows,
  findCampaignPickupPhotos,
  findOrderItems,
  findOrderSummaries,
  getAccountCampaignUsage,
  getSettings,
  insertOrderBatchWithNumber,
} from "../lib/db";
import {
  BusinessError,
  enforcePostInsertPurchaseLimit,
  maskAddress,
  maskPhone,
  resolveItems,
  toPublicLookupOrder,
  validatePublicFulfillment,
  validatePublicOrderProducts,
} from "../lib/order-logic";
import { consumeLookupRateLimit, getClientIp } from "../lib/rate-limit";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

function toPublicCampaign(row: typeof campaigns.$inferSelect, pickupPhotos: CampaignPickupPhoto[]): PublicCampaign {
  const { createdAt: _c, updatedAt: _u, ...rest } = row;
  return { ...rest, pickupPhotos };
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
    discountAmount: o.discountAmount,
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
  const ip = getClientIp(c);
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
      purchaseRules: s.purchaseRules,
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
    const list = open.length ? open : await db.select().from(campaigns).orderBy(desc(campaigns.id)).limit(1);
    const photos = await findCampaignPickupPhotos(
      db,
      list.map((r) => r.id),
    );
    return c.json(list.map((r) => toPublicCampaign(r, photos.get(r.id) ?? [])));
  })
  .get("/campaigns/:id/products", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    const rows = await c.var.db
      .select({
        id: products.id,
        name: products.name,
        kind: products.kind,
        collection: products.collection,
        variant: products.variant,
        price: products.price,
        imageKey: products.imageKey,
        soldOut: products.soldOut,
      })
      .from(products)
      .where(and(eq(products.campaignId, id), eq(products.isActive, true)))
      .orderBy(asc(products.collection), asc(products.name), asc(products.id));
    return c.json<PublicProduct[]>(rows);
  })
  /** Kiểm tra hạn mức còn lại của 1 tài khoản Threads trong đợt đang mở (chỉ trả max & remaining, không lộ lịch sử đơn hay PII). */
  .get("/campaigns/:id/usage", async (c) => {
    const blocked = await limited(c, c.env.USAGE_LIMITER, "Bạn kiểm tra quá nhanh, vui lòng đợi một chút");
    if (blocked) return blocked;
    const campaignId = parseId(c.req.param("id"));
    if (!campaignId) return c.json({ error: "Không tìm thấy đợt bán" }, 404);

    const db = c.var.db;
    const campaign = await db
      .select({ id: campaigns.id, isOpen: campaigns.isOpen })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .get();
    if (!campaign || !campaign.isOpen) return c.json({ error: "Không tìm thấy đợt bán" }, 404);

    const rawName = (c.req.query("name") ?? "").slice(0, 100);
    const nameNormalized = normalizeName(rawName);

    let usage = EMPTY_PURCHASE_USAGE;
    if (nameNormalized) {
      const customer = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.nameNormalized, nameNormalized))
        .get();
      if (customer) {
        usage = await getAccountCampaignUsage(db, campaignId, customer.id);
      }
    }

    const limits = getLimitsForBoxState(usage.hasBox);
    return c.json<PublicPurchaseUsage>({
      maxQuantity: limits.maxQuantity,
      maxValue: limits.maxValue,
      remainingQuantity: Math.max(0, limits.maxQuantity - usage.quantity),
      remainingValue: Math.max(0, limits.maxValue - usage.value),
    });
  })
  .post("/orders", validate("json", publicOrderSchema), async (c) => {
    const blocked = await limited(c, c.env.ORDER_LIMITER, "Bạn đặt hàng quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const input = c.req.valid("json");
    const db = c.var.db;
    const now = Date.now();

    validatePublicFulfillment(input.fulfillment, now);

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
        ),
      );
    const productMap = new Map(productRows.map((p) => [p.id, p]));
    validatePublicOrderProducts(input.items, productMap);

    const socialName = cleanDisplayName(input.socialName);
    const nameNormalized = normalizeName(socialName);
    if (!nameNormalized) throw new BusinessError("Nhập tên Threads hợp lệ để shop nhận ra bạn", 400);
    let customer = await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();

    const { items } = resolveItems([], input.items, productMap, now);
    const incomingLines = items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, kind: i.productKind }));
    const existingUsage = customer ? await getAccountCampaignUsage(db, campaign.id, customer.id) : EMPTY_PURCHASE_USAGE;
    const ruleCheck = evaluatePurchaseRules(existingUsage, incomingLines, socialName);
    if (!ruleCheck.ok) {
      throw new BusinessError(ruleCheck.message!, 409);
    }

    // Khớp khách theo tên đã chuẩn hoá, chưa có thì tạo mới (shop kiểm tra lại khi xác nhận)
    if (!customer) {
      customer = await db
        .insert(customers)
        .values({ socialName, nameNormalized, platform: input.platform ?? "threads" })
        .onConflictDoNothing()
        .returning()
        .get();
      customer ??= await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();
    }
    if (!customer) throw new Error("Không tạo được khách hàng");

    // Đơn mới không tính phí cam (fee = 0), áp dụng khuyến mãi >= 4 món giảm 20.000đ
    const totals = calcTotals(items, "per_item", 0);
    const order = await insertOrderBatchWithNumber(
      db,
      {
        campaignId: campaign.id,
        customerId: customer.id,
        source: "customer",
        status: "pending",
        fulfillment: input.fulfillment,
        recipientName: null,
        recipientPhone: null,
        recipientAddress: null,
        customerNote: input.customerNote,
        feeMode: "per_item",
        feeRate: 0,
        feeAmount: 0,
        discountAmount: totals.discountAmount,
        subtotal: totals.subtotal,
        total: totals.total,
        createdAt: now,
        updatedAt: now,
      },
      items,
      "Khách tự đặt",
      [{ action: "create", fromValue: null, toValue: null }],
      now,
    );

    // Hậu kiểm hạn mức ngay sau khi chèn: vì đơn + items đã chèn nguyên tử trong 1 batch, chỉ đếm các đơn đi trước (id < order.id) để đơn đầu giữ chỗ, đơn sau tự huỷ
    const usageExcludingCurrent = await getAccountCampaignUsage(db, campaign.id, customer.id, { beforeOrderId: order.id });
    await enforcePostInsertPurchaseLimit({
      usageExcludingCurrent,
      incomingItems: incomingLines,
      socialName,
      cancelOrder: async (reason) => {
        const cancelNow = Date.now();
        await db.batch([
          db.update(orders).set({ cancelledAt: cancelNow, updatedAt: cancelNow }).where(eq(orders.id, order.id)),
          db
            .insert(orderEvents)
            .values(eventRows(order.id, "Hệ thống", [{ action: "auto_cancel_limit", fromValue: null, toValue: reason }], cancelNow)),
        ]);
      },
    });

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
  /** Tra 1 đơn bằng số đơn + social name: chỉ trả code + accessKey để mở trang bill. */
  .post("/track", validate("json", trackSchema), async (c) => {
    const blocked = await limited(c, c.env.LOOKUP_LIMITER, "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const { code, name } = c.req.valid("json");
    const nameNormalized = normalizeName(name);
    if (!nameNormalized) return c.json({ error: NOT_FOUND }, 404);
    const db = c.var.db;
    const [summary] = await findOrderSummaries(
      db,
      and(eq(orders.code, code), eq(customers.nameNormalized, nameNormalized)),
      "desc",
      1,
    );
    if (!summary) return c.json({ error: NOT_FOUND }, 404);
    return c.json<PublicTrackResult>({ code: summary.code, accessKey: summary.accessKey });
  })
  /** Tra danh sách đơn tối thiểu bằng social name (không trả PII hay accessKey). */
  .post("/lookup", validate("json", lookupSchema), async (c) => {
    const d1Limit = await consumeLookupRateLimit(c.var.db, getClientIp(c));
    if (!d1Limit.allowed) {
      return c.json({ error: "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại" }, 429);
    }
    const blocked = await limited(c, c.env.LOOKUP_LIMITER, "Bạn tra cứu quá nhanh, vui lòng đợi 1 phút rồi thử lại");
    if (blocked) return blocked;
    const nameNormalized = normalizeName(c.req.valid("json").name);
    if (!nameNormalized) return c.json({ error: "Không tìm thấy đơn hàng với tên này" }, 404);
    const db = c.var.db;
    const customer = await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();
    if (!customer) return c.json({ error: "Không tìm thấy đơn hàng với tên này" }, 404);

    const summaries = await findOrderSummaries(db, eq(orders.customerId, customer.id), "desc", 100);
    const items = await findOrderItems(
      db,
      summaries.map((o) => o.id),
    );
    return c.json<PublicLookupResult>({
      socialName: customer.socialName,
      orders: summaries.map((o) => toPublicLookupOrder(o, items.get(o.id) ?? [])),
    });
  });
