import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { SheetsExportPayload, SheetsExportResult } from "../../shared/types";
import { customers, orderItems, orders, products, restockBatches, restockItems, stockMoves } from "../db/schema";
import { type DB, findCampaign } from "../lib/db";
import { buildSheetsExportPayload } from "../lib/sheets-export";
import { parseId } from "../lib/validate";
import type { AppEnv } from "../types";

function parseCampaignId(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  return parseId(String(raw ?? ""));
}

export async function loadCampaignExportPayload(db: DB, campaignId: number): Promise<SheetsExportPayload | null> {
  const campaign = await findCampaign(db, campaignId);
  if (!campaign) return null;

  const [productRows, orderRows, orderItemRows, batchRows, legacyMoveRows] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        variant: products.variant,
        kind: products.kind,
        collection: products.collection,
      })
      .from(products)
      .where(and(eq(products.campaignId, campaignId), eq(products.isActive, true)))
      .orderBy(asc(products.collection), asc(products.name), asc(products.id)),
    db
      .select({
        id: orders.id,
        code: orders.code,
        socialName: customers.socialName,
        total: orders.total,
        fulfillment: orders.fulfillment,
        paymentStatus: orders.paymentStatus,
        paymentMethod: orders.paymentMethod,
        status: orders.status,
        cancelledAt: orders.cancelledAt,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(eq(orders.campaignId, campaignId), isNull(orders.cancelledAt)))
      .orderBy(asc(orders.code)),
    db
      .select({
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        name: orderItems.name,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(eq(orders.campaignId, campaignId), isNull(orders.cancelledAt)))
      .orderBy(asc(orderItems.id)),
    db
      .select({
        id: restockBatches.id,
        batchNumber: restockBatches.batchNumber,
        note: restockBatches.note,
        createdAt: restockBatches.createdAt,
      })
      .from(restockBatches)
      .where(eq(restockBatches.campaignId, campaignId))
      .orderBy(asc(restockBatches.batchNumber), asc(restockBatches.id)),
    db
      .select({
        productId: stockMoves.productId,
        quantity: stockMoves.quantity,
      })
      .from(stockMoves)
      .where(eq(stockMoves.campaignId, campaignId)),
  ]);

  const batchIds = batchRows.map((b) => b.id);
  const batchItemRows = batchIds.length
    ? await db
        .select({
          batchId: restockItems.batchId,
          productId: restockItems.productId,
          quantity: restockItems.quantity,
        })
        .from(restockItems)
        .where(inArray(restockItems.batchId, batchIds))
        .orderBy(asc(restockItems.id))
    : [];

  return buildSheetsExportPayload({
    campaign: { id: campaign.id, name: campaign.name },
    products: productRows,
    orders: orderRows,
    orderItems: orderItemRows,
    restockBatches: batchRows,
    restockItems: batchItemRows,
    legacyMoves: legacyMoveRows,
  });
}

export const exportRoutes = new Hono<AppEnv>()
  .get("/data", async (c) => {
    const campaignId = parseCampaignId(c.req.query("campaignId") ?? "");
    if (!campaignId) {
      return c.json({ error: "Vui lòng chọn đợt bán cần xuất" }, 400);
    }

    const payload = await loadCampaignExportPayload(c.var.db, campaignId);
    if (!payload) {
      return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    }

    return c.json<SheetsExportPayload>(payload);
  })
  .post("/sheets", async (c) => {
    const body = (await c.req.json<{ campaignId?: unknown }>().catch(() => null)) ?? {};
    const campaignId = parseCampaignId(body.campaignId ?? c.req.query("campaignId") ?? "");

    if (!campaignId) {
      return c.json({ error: "Vui lòng chọn đợt bán cần xuất" }, 400);
    }

    const appsScriptUrl = c.env.APPS_SCRIPT_URL?.trim();
    const exportToken = c.env.SHEETS_EXPORT_TOKEN?.trim();
    if (!appsScriptUrl || !exportToken) {
      return c.json({ error: "Chưa cấu hình APPS_SCRIPT_URL hoặc SHEETS_EXPORT_TOKEN" }, 500);
    }

    const payload = await loadCampaignExportPayload(c.var.db, campaignId);
    if (!payload) {
      return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    }

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(appsScriptUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: exportToken, ...payload }),
        redirect: "follow",
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      console.error("Failed to call Apps Script Web App:", err);
      const errName = typeof err === "object" && err !== null && "name" in err ? String(err.name) : "";
      if (errName === "TimeoutError" || errName === "AbortError") {
        return c.json({ error: "Google Apps Script phản hồi quá lâu (quá 25 giây), vui lòng thử lại" }, 504);
      }
      return c.json({ error: "Không thể kết nối tới Google Apps Script" }, 502);
    }

    const rawText = await upstreamRes.text();
    let parsed: { ok?: boolean; error?: string; spreadsheetUrl?: string; ordersWritten?: number; batchesWritten?: number } | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!upstreamRes.ok || !parsed || parsed.ok !== true || !parsed.spreadsheetUrl) {
      console.error("Apps Script export failed:", upstreamRes.status, rawText.slice(0, 300));
      if (
        upstreamRes.status === 401 ||
        upstreamRes.status === 403 ||
        rawText.includes("Truy cập bị từ chối") ||
        rawText.includes("Access Denied")
      ) {
        return c.json(
          { error: "Apps Script chưa được cấp quyền truy cập Web App (403). Vui lòng mở script trên Google để cấp quyền một lần." },
          502,
        );
      }
      return c.json(
        { error: parsed?.error || "Xuất Google Sheet thất bại, vui lòng kiểm tra lại cấu hình Apps Script" },
        502,
      );
    }

    return c.json<SheetsExportResult>({
      ok: true,
      spreadsheetUrl: parsed.spreadsheetUrl,
      ordersWritten: Number(parsed.ordersWritten ?? payload.orders.length),
      batchesWritten: Number(parsed.batchesWritten ?? payload.restocks.length),
    });
  });
