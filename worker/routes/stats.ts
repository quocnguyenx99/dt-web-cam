import { and, gte, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { settingsSchema } from "../../shared/schemas";
import type { Stats } from "../../shared/types";
import { orders } from "../db/schema";
import { getSettings, saveSettings } from "../lib/db";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

const active = sql`${orders.cancelledAt} is null`;
const sumWhen = (cond: ReturnType<typeof sql>, value: ReturnType<typeof sql>) =>
  sql<number>`coalesce(sum(case when ${active} and ${cond} then ${value} else 0 end), 0)`;

export const statsRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const from = Number(c.req.query("from")) || undefined;
  const to = Number(c.req.query("to")) || undefined;
  const range = and(from ? gte(orders.createdAt, from) : undefined, to ? lte(orders.createdAt, to) : undefined);

  const one = sql`1`;
  const row = await c.var.db
    .select({
      orderCount: sumWhen(sql`1 = 1`, one),
      preparing: sumWhen(sql`${orders.status} = 'preparing'`, one),
      ready: sumWhen(sql`${orders.status} = 'ready'`, one),
      delivered: sumWhen(sql`${orders.status} = 'delivered'`, one),
      cancelled: sql<number>`coalesce(sum(case when ${orders.cancelledAt} is not null then 1 else 0 end), 0)`,
      subtotal: sumWhen(sql`1 = 1`, sql`${orders.subtotal}`),
      feeAmount: sumWhen(sql`1 = 1`, sql`${orders.feeAmount}`),
      total: sumWhen(sql`1 = 1`, sql`${orders.total}`),
      // paidAmount của đơn "Chưa thu" là phần đã thu trước khi đơn được thêm món
      paidCash: sumWhen(sql`${orders.paymentMethod} = 'cash'`, sql`${orders.paidAmount}`),
      paidTransfer: sumWhen(sql`${orders.paymentMethod} = 'transfer'`, sql`${orders.paidAmount}`),
      unpaid: sumWhen(sql`${orders.paymentStatus} = 'unpaid'`, sql`${orders.total} - ${orders.paidAmount}`),
      unpaidCount: sumWhen(sql`${orders.paymentStatus} = 'unpaid'`, one),
    })
    .from(orders)
    .where(range)
    .get();

  const n = (v: unknown) => Number(v ?? 0);
  return c.json<Stats>({
    orderCount: n(row?.orderCount),
    byStatus: { preparing: n(row?.preparing), ready: n(row?.ready), delivered: n(row?.delivered) },
    cancelled: n(row?.cancelled),
    subtotal: n(row?.subtotal),
    feeAmount: n(row?.feeAmount),
    total: n(row?.total),
    paidCash: n(row?.paidCash),
    paidTransfer: n(row?.paidTransfer),
    unpaid: n(row?.unpaid),
    unpaidCount: n(row?.unpaidCount),
  });
});

export const settingsRoutes = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await getSettings(c.var.db)))
  .put("/", validate("json", settingsSchema), async (c) => {
    await saveSettings(c.var.db, c.req.valid("json"));
    return c.json(await getSettings(c.var.db));
  });
