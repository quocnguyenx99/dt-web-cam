import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { PurchaseLimitErrorBody } from "../../shared/types";
import { campaigns, customers, orders, products } from "../db/schema";
import { createDb } from "../lib/db";
import { BusinessError } from "../lib/order-logic";
import { createInMemoryD1 } from "../test-utils/in-memory-d1";
import type { AppEnv } from "../types";
import { orderRoutes } from "./orders";

function setupOrdersApp() {
  const { d1 } = createInMemoryD1();
  const db = createDb(d1);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/orders", orderRoutes);
  app.onError((err, c) => {
    if (err instanceof BusinessError) return c.json({ error: err.message }, err.status);
    return c.json({ error: "Internal error" }, 500);
  });
  return { app, db };
}

async function seedCampaignCustomerProducts(db: ReturnType<typeof createDb>) {
  const campaign = await db.insert(campaigns).values({ name: "Đợt Test" }).returning().get();
  const customer = await db.insert(customers).values({ socialName: "@khach_rule", nameNormalized: "khachrule" }).returning().get();
  const cheapMerch = await db
    .insert(products)
    .values({ campaignId: campaign.id, name: "Móc khoá", kind: "merch", price: 100_000 })
    .returning()
    .get();
  const expensiveMerch = await db
    .insert(products)
    .values({ campaignId: campaign.id, name: "Áo khoác", kind: "merch", price: 500_000 })
    .returning()
    .get();
  const box = await db
    .insert(products)
    .values({ campaignId: campaign.id, name: "Box thẻ", kind: "box", price: 1_200_000 })
    .returning()
    .get();
  return { campaign, customer, cheapMerch, expensiveMerch, box };
}

describe("orderRoutes admin purchase limit check + override", () => {
  it("POST /api/orders trả 409 với thông báo vi phạm khi vượt hạn mức mà không có overrideLimit, và cho tạo 201 khi overrideLimit: true", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    const payload = {
      campaignId: campaign.id,
      customerId: customer.id,
      items: [{ productId: cheapMerch.id, quantity: 6 }],
      fulfillment: "sg_pickup",
      noteInternal: null,
      shippingFee: null,
      feeMode: "per_item",
      feeRate: 0,
    };

    const blocked = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as PurchaseLimitErrorBody;
    expect(blockedBody.code).toBe("PURCHASE_LIMIT_EXCEEDED");
    expect(blockedBody.error).toContain("tối đa 5 món");
    expect(blockedBody.ruleViolation.totalQuantity).toBe(6);

    const allowed = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, overrideLimit: true }),
    });
    expect(allowed.status).toBe(201);
    const created = (await allowed.json()) as { id: number; itemCount: number };
    expect(created.itemCount).toBe(6);
  });

  it("POST /api/orders cộng dồn đơn đang hoạt động trước đó của khách trong cùng đợt", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    // Đơn 1: 4 món (hợp lệ)
    const first = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 4 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(first.status).toBe(201);

    // Đơn 2: thêm 2 món -> tổng 6 món > 5 -> bị chặn 409 nếu không override
    const secondBlocked = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 2 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(secondBlocked.status).toBe(409);
    const body = (await secondBlocked.json()) as PurchaseLimitErrorBody;
    expect(body.error).toContain("@khach_rule");
    expect(body.ruleViolation.existingQuantity).toBe(4);
    expect(body.ruleViolation.totalQuantity).toBe(6);
  });

  it("PUT /api/orders/:id kiểm tra hạn mức (loại trừ chính đơn đang sửa) và cho lưu khi overrideLimit: true", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, expensiveMerch } = await seedCampaignCustomerProducts(db);

    const createRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: expensiveMerch.id, quantity: 1 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; items: { id: number; productId: number }[] };

    // Sửa lại chính đơn này: 1 món 500k vẫn hợp lệ (không tự cộng dồn chính nó)
    const okEdit = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: expensiveMerch.id, quantity: 1 }],
        fulfillment: "concert_day3",
      }),
    });
    expect(okEdit.status).toBe(200);

    // Sửa thành 2 món × 500k = 1.000.000đ (> 800k) -> 409 nếu không override
    const blockedEdit = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: expensiveMerch.id, quantity: 2 }],
        fulfillment: "concert_day3",
      }),
    });
    expect(blockedEdit.status).toBe(409);
    const blockedBody = (await blockedEdit.json()) as PurchaseLimitErrorBody;
    expect(blockedBody.code).toBe("PURCHASE_LIMIT_EXCEEDED");
    expect(blockedBody.ruleViolation.totalValue).toBe(1_000_000);

    // Gửi kèm overrideLimit: true -> 200
    const overrideEdit = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: expensiveMerch.id, quantity: 2 }],
        fulfillment: "concert_day3",
        overrideLimit: true,
      }),
    });
    expect(overrideEdit.status).toBe(200);
  });

  it("PATCH /api/orders/:id/state kiểm tra lại hạn mức khi khôi phục đơn đã huỷ và cho khôi phục khi overrideLimit: true", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch, box } = await seedCampaignCustomerProducts(db);

    // Tạo đơn A (3 món), rồi huỷ
    const aRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 3 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(aRes.status).toBe(201);
    const orderA = (await aRes.json()) as { id: number };

    const cancelA = await app.request(`/api/orders/${orderA.id}/state`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cancelled: true }),
    });
    expect(cancelA.status).toBe(200);

    // Tạo đơn B có Box thẻ (1 món box = limit với box là 3 món, 1.6tr)
    const bRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: box.id, quantity: 1 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(bRes.status).toBe(201);

    // Khôi phục đơn A (3 món + 1 box = 4 món > 3) -> bị chặn 409 nếu không override
    const restoreBlocked = await app.request(`/api/orders/${orderA.id}/state`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cancelled: false }),
    });
    expect(restoreBlocked.status).toBe(409);
    const blockedBody = (await restoreBlocked.json()) as PurchaseLimitErrorBody;
    expect(blockedBody.code).toBe("PURCHASE_LIMIT_EXCEEDED");
    expect(blockedBody.ruleViolation.hasBox).toBe(true);
    expect(blockedBody.ruleViolation.totalQuantity).toBe(4);

    // Khôi phục với overrideLimit: true -> 200
    const restoreAllowed = await app.request(`/api/orders/${orderA.id}/state`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cancelled: false, overrideLimit: true }),
    });
    expect(restoreAllowed.status).toBe(200);
    const restored = (await restoreAllowed.json()) as { cancelledAt: number | null };
    expect(restored.cancelledAt).toBeNull();
  });
});

describe("orderRoutes fulfillment options", () => {
  it("POST /api/orders từ chối fulfillment cũ ('concert', 'sg_ship') với 400", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    for (const legacy of ["concert", "sg_ship"] as const) {
      const res = await app.request("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaignId: campaign.id,
          customerId: customer.id,
          items: [{ productId: cheapMerch.id, quantity: 1 }],
          fulfillment: legacy,
          ...(legacy === "sg_ship"
            ? { recipientName: "A", recipientPhone: "0901234567", recipientAddress: "Q1" }
            : {}),
        }),
      });
      expect(res.status).toBe(400);
    }
  });

  it("PUT /api/orders/:id vẫn giữ được fulfillment cũ ('concert', 'sg_ship') khi sửa đơn lịch sử", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    const createRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 1 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; items: { id: number }[] };

    // Giả lập đơn cũ mang fulfillment "concert"
    await db.update(orders).set({ fulfillment: "concert" }).where(eq(orders.id, created.id));
    const editConcert = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: cheapMerch.id, quantity: 2 }],
        fulfillment: "concert",
      }),
    });
    expect(editConcert.status).toBe(200);
    const concertBody = (await editConcert.json()) as { order: { fulfillment: string } };
    expect(concertBody.order.fulfillment).toBe("concert");

    // Giả lập đơn cũ mang fulfillment "sg_ship"
    await db
      .update(orders)
      .set({
        fulfillment: "sg_ship",
        recipientName: "Khách cũ",
        recipientPhone: "0901234567",
        recipientAddress: "123 Lê Lợi",
        shippingFee: 30_000,
      })
      .where(eq(orders.id, created.id));

    const editShip = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: cheapMerch.id, quantity: 2 }],
        fulfillment: "sg_ship",
        recipientName: "Khách cũ",
        recipientPhone: "0901234567",
        recipientAddress: "123 Lê Lợi",
        shippingFee: 30_000,
      }),
    });
    expect(editShip.status).toBe(200);
    const shipBody = (await editShip.json()) as { order: { fulfillment: string; shippingFee: number | null } };
    expect(shipBody.order.fulfillment).toBe("sg_ship");
    expect(shipBody.order.shippingFee).toBe(30_000);
  });
});

describe("orderRoutes discount behavior (DWC-26)", () => {
  it("POST /api/orders với 4 món không áp dụng giảm giá 20.000đ", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 4 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { subtotal: number; discountAmount: number; total: number };
    expect(created.subtotal).toBe(400_000);
    expect(created.discountAmount).toBe(0);
    expect(created.total).toBe(400_000);
  });

  it("PUT /api/orders/:id giữ nguyên discountAmount đã lưu trên đơn cũ", async () => {
    const { app, db } = setupOrdersApp();
    const { campaign, customer, cheapMerch } = await seedCampaignCustomerProducts(db);

    const createRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        campaignId: campaign.id,
        customerId: customer.id,
        items: [{ productId: cheapMerch.id, quantity: 4 }],
        fulfillment: "sg_pickup",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; items: { id: number; productId: number }[] };

    // Giả lập đơn cũ đã được lưu khuyến mãi 20.000đ trong DB
    await db
      .update(orders)
      .set({ discountAmount: 20_000, total: 380_000 })
      .where(eq(orders.id, created.id));

    const editRes = await app.request(`/api/orders/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        items: [{ itemId: created.items[0].id, productId: cheapMerch.id, quantity: 5 }],
        fulfillment: "concert_day4",
      }),
    });
    expect(editRes.status).toBe(200);
    const body = (await editRes.json()) as { order: { subtotal: number; discountAmount: number; total: number } };
    expect(body.order.subtotal).toBe(500_000);
    expect(body.order.discountAmount).toBe(20_000);
    expect(body.order.total).toBe(480_000);
  });
});
