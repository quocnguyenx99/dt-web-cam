import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { type Fulfillment, SG_FULFILLMENTS } from "../../shared/constants";
import { settingsSchema } from "../../shared/schemas";
import type { Stats } from "../../shared/types";
import { orders } from "../db/schema";
import { getSettings, saveSettings } from "../lib/db";
import { parseId, validate } from "../lib/validate";
import type { AppEnv } from "../types";

export type StatsWhere = "all" | "concert_day3" | "concert_day4" | "sg";

/** Chuyển bộ lọc địa điểm thống kê (`where`) thành danh sách fulfillment cần lọc (null = tất cả). */
export function resolveStatsFulfillments(where?: string | null): Fulfillment[] | null {
  switch (where) {
    case "concert_day3":
      return ["concert_day3"];
    case "concert_day4":
      return ["concert_day4"];
    case "sg":
      return [...SG_FULFILLMENTS];
    default:
      return null;
  }
}

export function buildStatsFilter(campaignId?: number | null, where?: string | null) {
  const fulfillments = resolveStatsFulfillments(where);
  return and(
    campaignId ? eq(orders.campaignId, campaignId) : undefined,
    fulfillments
      ? fulfillments.length === 1
        ? eq(orders.fulfillment, fulfillments[0])
        : inArray(orders.fulfillment, fulfillments)
      : undefined,
  );
}

const active = sql`${orders.cancelledAt} is null`;
const sumWhen = (cond: ReturnType<typeof sql>, value: ReturnType<typeof sql>) =>
  sql<number>`coalesce(sum(case when ${active} and ${cond} then ${value} else 0 end), 0)`;

export const statsRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const whereParam = c.req.query("where");
  const campaignId = parseId(c.req.query("campaignId") ?? "");
  const filter = buildStatsFilter(campaignId, whereParam);

  const one = sql`1`;
  // Đơn chờ xác nhận chưa tính vào doanh thu, chỉ đếm riêng
  const confirmed = sql`${orders.status} <> 'pending'`;
  const row = await c.var.db
    .select({
      orderCount: sumWhen(confirmed, one),
      pending: sumWhen(sql`${orders.status} = 'pending'`, one),
      preparing: sumWhen(sql`${orders.status} = 'preparing'`, one),
      ready: sumWhen(sql`${orders.status} = 'ready'`, one),
      delivered: sumWhen(sql`${orders.status} = 'delivered'`, one),
      cancelled: sql<number>`coalesce(sum(case when ${orders.cancelledAt} is not null then 1 else 0 end), 0)`,
      subtotal: sumWhen(confirmed, sql`${orders.subtotal}`),
      feeAmount: sumWhen(confirmed, sql`${orders.feeAmount}`),
      discountAmount: sumWhen(confirmed, sql`${orders.discountAmount}`),
      shippingFee: sumWhen(confirmed, sql`coalesce(${orders.shippingFee}, 0)`),
      total: sumWhen(confirmed, sql`${orders.total}`),
      // paidAmount của đơn "Chưa thu" là phần đã thu trước khi đơn được thêm món
      paidCash: sumWhen(sql`${orders.paymentMethod} = 'cash'`, sql`${orders.paidAmount}`),
      paidTransfer: sumWhen(sql`${orders.paymentMethod} = 'transfer'`, sql`${orders.paidAmount}`),
      unpaid: sumWhen(sql`${orders.paymentStatus} = 'unpaid' and ${confirmed}`, sql`${orders.total} - ${orders.paidAmount}`),
      unpaidCount: sumWhen(sql`${orders.paymentStatus} = 'unpaid' and ${confirmed}`, one),
    })
    .from(orders)
    .where(filter)
    .get();

  const n = (v: unknown) => Number(v ?? 0);
  return c.json<Stats>({
    orderCount: n(row?.orderCount),
    byStatus: { pending: n(row?.pending), preparing: n(row?.preparing), ready: n(row?.ready), delivered: n(row?.delivered) },
    cancelled: n(row?.cancelled),
    subtotal: n(row?.subtotal),
    feeAmount: n(row?.feeAmount),
    discountAmount: n(row?.discountAmount),
    shippingFee: n(row?.shippingFee),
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
