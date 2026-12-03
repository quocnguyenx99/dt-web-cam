import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import { cleanDisplayName, normalizeName } from "../../shared/normalize";
import { customerInputSchema } from "../../shared/schemas";
import type { CustomerWithOpenOrders } from "../../shared/types";
import { customers, orders } from "../db/schema";
import { containsText, type DB, findOrderSummaries, openOrderCondition, toCustomer } from "../lib/db";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

/** Giới hạn mỗi batch ≤ 80 id để tổng bound params (id + 3 status + limit) luôn dưới ngưỡng 100 của D1. */
const CUSTOMER_ID_CHUNK_SIZE = 80;

function chunkIds(ids: number[], size: number): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

async function withOpenOrders(db: DB, rows: (typeof customers.$inferSelect)[]): Promise<CustomerWithOpenOrders[]> {
  if (!rows.length) return [];
  const idChunks = chunkIds(
    rows.map((r) => r.id),
    CUSTOMER_ID_CHUNK_SIZE,
  );
  const [openChunks, countChunks] = await Promise.all([
    Promise.all(
      idChunks.map((chunk) =>
        findOrderSummaries(db, and(inArray(orders.customerId, chunk), openOrderCondition()), "desc", 500),
      ),
    ),
    Promise.all(
      idChunks.map((chunk) =>
        db.select({ customerId: orders.customerId, n: count() }).from(orders).where(inArray(orders.customerId, chunk)).groupBy(orders.customerId),
      ),
    ),
  ]);
  const open = openChunks.flat().sort((a, b) => b.createdAt - a.createdAt);
  const countMap = new Map(countChunks.flat().map((r) => [r.customerId, Number(r.n)]));
  return rows.map((r) => ({
    ...toCustomer(r),
    openOrders: open.filter((o) => o.customerId === r.id),
    orderCount: countMap.get(r.id) ?? 0,
  }));
}

export const customerRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const q = normalizeName(c.req.query("q") ?? "");
    const rows = await c.var.db
      .select()
      .from(customers)
      .where(q ? containsText(customers.nameNormalized, q) : undefined)
      .orderBy(desc(customers.createdAt))
      .limit(q ? 20 : 100);
    return c.json(await withOpenOrders(c.var.db, rows));
  })
  /** Khớp chính xác tên (sau chuẩn hoá) – dùng để cảnh báo trùng tên khi tạo khách / tạo đơn. */
  .get("/check", async (c) => {
    const name = normalizeName(c.req.query("name") ?? "");
    if (!name) return c.json(null);
    const row = await c.var.db.select().from(customers).where(eq(customers.nameNormalized, name)).get();
    return c.json(row ? (await withOpenOrders(c.var.db, [row]))[0] : null);
  })
  .get("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    const row = id ? await c.var.db.select().from(customers).where(eq(customers.id, id)).get() : undefined;
    if (!row) return c.json({ error: "Không tìm thấy khách hàng" }, 404);
    const list = await findOrderSummaries(c.var.db, eq(orders.customerId, row.id), "desc", 200);
    return c.json({ customer: toCustomer(row), orders: list });
  })
  .post("/", validate("json", customerInputSchema), async (c) => {
    const input = c.req.valid("json");
    const socialName = cleanDisplayName(input.socialName);
    const nameNormalized = normalizeName(socialName);
    if (!nameNormalized) return c.json({ error: "Nhập social name hợp lệ" }, 400);
    const db = c.var.db;
    const existing = await db.select().from(customers).where(eq(customers.nameNormalized, nameNormalized)).get();
    if (existing) {
      return c.json(
        { error: "Tên này đã có khách dùng", existing: (await withOpenOrders(db, [existing]))[0] },
        409,
      );
    }
    const row = await db
      .insert(customers)
      .values({ socialName, nameNormalized, platform: input.platform ?? "threads", note: input.note })
      .returning()
      .get();
    return c.json(toCustomer(row), 201);
  })
  .put("/:id", validate("json", customerInputSchema), async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy khách hàng" }, 404);
    const input = c.req.valid("json");
    const socialName = cleanDisplayName(input.socialName);
    const nameNormalized = normalizeName(socialName);
    if (!nameNormalized) return c.json({ error: "Nhập social name hợp lệ" }, 400);
    const db = c.var.db;
    const clash = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.nameNormalized, nameNormalized), ne(customers.id, id)))
      .get();
    if (clash) return c.json({ error: "Tên này đã có khách khác dùng, hãy thêm hậu tố phân biệt" }, 409);
    const row = await db
      .update(customers)
      .set({ socialName, nameNormalized, platform: input.platform ?? null, note: input.note })
      .where(eq(customers.id, id))
      .returning()
      .get();
    if (!row) return c.json({ error: "Không tìm thấy khách hàng" }, 404);
    return c.json(toCustomer(row));
  })
  .delete("/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) return c.json({ error: "Không tìm thấy khách hàng" }, 404);
    const [{ n }] = await c.var.db.select({ n: count() }).from(orders).where(eq(orders.customerId, id));
    if (n > 0) return c.json({ error: "Khách đã có đơn, không xoá được" }, 409);
    await c.var.db.delete(customers).where(eq(customers.id, id));
    return c.json({ ok: true });
  });
