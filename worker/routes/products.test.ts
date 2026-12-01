import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  campaigns,
  customers,
  orderItems,
  orders,
  products,
  restockBatches,
  restockItems,
  stockMoves,
} from "../db/schema";
import { createDb } from "../lib/db";
import { createInMemoryD1 } from "../test-utils/in-memory-d1";
import type { AppEnv } from "../types";
import { PRODUCT_DELETE_BLOCKED_MESSAGE, productRoutes } from "./products";

function setupApp() {
  const { d1 } = createInMemoryD1();
  const db = createDb(d1);
  const r2Delete = vi.fn().mockResolvedValue(undefined);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/products", productRoutes);
  return { app, db, r2Delete, env: { IMAGES: { delete: r2Delete } } as never };
}

describe("productRoutes DELETE /:id", () => {
  it("cho phép xoá sản phẩm chưa có đơn hay dữ liệu nhập kho và dọn ảnh R2 không còn dùng", async () => {
    const { app, db, r2Delete, env } = setupApp();
    const campaign = await db.insert(campaigns).values({ name: "Đợt 1" }).returning().get();
    const product = await db
      .insert(products)
      .values({ campaignId: campaign.id, name: "Món sạch", price: 50_000, imageKey: "products/clean.png" })
      .returning()
      .get();

    const res = await app.request(`/api/products/${product.id}`, { method: "DELETE" }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(r2Delete).toHaveBeenCalledWith("products/clean.png");
    expect(await db.select().from(products).where(eq(products.id, product.id)).get()).toBeUndefined();
  });

  it("chặn xoá (409) khi sản phẩm đã có dòng trong order_items", async () => {
    const { app, db, env } = setupApp();
    const campaign = await db.insert(campaigns).values({ name: "Đợt 1" }).returning().get();
    const customer = await db.insert(customers).values({ socialName: "@khach1", nameNormalized: "khach1" }).returning().get();
    const product = await db.insert(products).values({ campaignId: campaign.id, name: "Món có đơn", price: 100_000 }).returning().get();
    const order = await db
      .insert(orders)
      .values({ code: 1, accessKey: "abc123", campaignId: campaign.id, customerId: customer.id })
      .returning()
      .get();
    await db.insert(orderItems).values({
      orderId: order.id,
      productId: product.id,
      name: product.name,
      unitPrice: product.price,
      quantity: 1,
      lineTotal: product.price,
    });

    const res = await app.request(`/api/products/${product.id}`, { method: "DELETE" }, env);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: PRODUCT_DELETE_BLOCKED_MESSAGE });
    expect(await db.select().from(products).where(eq(products.id, product.id)).get()).toBeDefined();
  });

  it("chặn xoá (409) khi sản phẩm đã có dòng trong restock_items", async () => {
    const { app, db, env } = setupApp();
    const campaign = await db.insert(campaigns).values({ name: "Đợt 1" }).returning().get();
    const product = await db.insert(products).values({ campaignId: campaign.id, name: "Món đã nhập", price: 100_000 }).returning().get();
    const batch = await db.insert(restockBatches).values({ campaignId: campaign.id, batchNumber: 1 }).returning().get();
    await db.insert(restockItems).values({ batchId: batch.id, productId: product.id, quantity: 5 });

    const res = await app.request(`/api/products/${product.id}`, { method: "DELETE" }, env);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: PRODUCT_DELETE_BLOCKED_MESSAGE });
    expect(await db.select().from(products).where(eq(products.id, product.id)).get()).toBeDefined();
  });

  it("chặn xoá (409) khi sản phẩm đã có dòng trong stock_moves", async () => {
    const { app, db, env } = setupApp();
    const campaign = await db.insert(campaigns).values({ name: "Đợt 1" }).returning().get();
    const product = await db.insert(products).values({ campaignId: campaign.id, name: "Món legacy", price: 100_000 }).returning().get();
    await db.insert(stockMoves).values({
      campaignId: campaign.id,
      productId: product.id,
      location: "warehouse",
      quantity: 2,
      kind: "purchase",
    });

    const res = await app.request(`/api/products/${product.id}`, { method: "DELETE" }, env);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: PRODUCT_DELETE_BLOCKED_MESSAGE });
    expect(await db.select().from(products).where(eq(products.id, product.id)).get()).toBeDefined();
  });
});
