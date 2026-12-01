import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { SheetsExportPayload, SheetsExportResult, SheetsSyncStatus } from "../../shared/types";
import {
  campaigns,
  customers,
  orderItems,
  orders,
  products,
  restockBatches,
  restockItems,
  settings,
  stockMoves,
} from "../db/schema";
import { type DB, findCampaign } from "./db";
import { buildSheetsExportPayload } from "./sheets-export";

export const SHEETS_SYNC_KEY_PREFIX = "sheets_sync:";
const APPS_SCRIPT_TIMEOUT_MS = 25_000;

export interface SheetsEnvBindings {
  APPS_SCRIPT_URL?: string;
  SHEETS_EXPORT_TOKEN?: string;
}

export interface StoredSheetsSyncMarker {
  fingerprint: string;
  syncedAt: number;
  ordersWritten: number;
  batchesWritten: number;
  spreadsheetUrl: string;
}

export class SheetsExportError extends Error {
  status: 400 | 404 | 500 | 502 | 504;

  constructor(status: 400 | 404 | 500 | 502 | 504, message: string) {
    super(message);
    this.status = status;
  }
}

export function sheetsSyncSettingKey(campaignId: number): string {
  return `${SHEETS_SYNC_KEY_PREFIX}${campaignId}`;
}

function canPersistSyncMarker(db: DB): boolean {
  return typeof (db as unknown as { insert?: unknown }).insert === "function";
}

export async function getSheetsSyncMarker(db: DB, campaignId: number): Promise<StoredSheetsSyncMarker | null> {
  if (typeof (db as unknown as { select?: unknown }).select !== "function") return null;
  const row = await db.select().from(settings).where(eq(settings.key, sheetsSyncSettingKey(campaignId))).get();
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<StoredSheetsSyncMarker>;
    if (
      typeof parsed.fingerprint !== "string" ||
      typeof parsed.syncedAt !== "number" ||
      typeof parsed.spreadsheetUrl !== "string"
    ) {
      return null;
    }
    return {
      fingerprint: parsed.fingerprint,
      syncedAt: parsed.syncedAt,
      ordersWritten: Number(parsed.ordersWritten ?? 0),
      batchesWritten: Number(parsed.batchesWritten ?? 0),
      spreadsheetUrl: parsed.spreadsheetUrl,
    };
  } catch {
    return null;
  }
}

export async function getSheetsSyncStatus(db: DB, campaignId: number): Promise<SheetsSyncStatus> {
  const marker = await getSheetsSyncMarker(db, campaignId);
  if (!marker) {
    return {
      campaignId,
      syncedAt: null,
      ordersWritten: null,
      batchesWritten: null,
      spreadsheetUrl: null,
    };
  }
  return {
    campaignId,
    syncedAt: marker.syncedAt,
    ordersWritten: marker.ordersWritten,
    batchesWritten: marker.batchesWritten,
    spreadsheetUrl: marker.spreadsheetUrl,
  };
}

export async function saveSheetsSyncMarker(db: DB, campaignId: number, marker: StoredSheetsSyncMarker): Promise<void> {
  const key = sheetsSyncSettingKey(campaignId);
  const value = JSON.stringify(marker);
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

/**
 * Tính fingerprint gọn từ các bảng ảnh hưởng đến dữ liệu Google Sheet của đợt bán:
 * - `campaigns`: `name`, `updated_at`
 * - `products`: `count`, số SP `is_active`, `max(updated_at)`, `max(id)`
 * - `orders`: `count`, số đơn chưa huỷ, `max(updated_at)`, `max(created_at)`, `max(cancelled_at)`, `max(id)`, tổng `total` đơn chưa huỷ
 * - `order_items`: `count`, tổng `quantity`, `max(id)` theo đơn của đợt
 * - `restock_batches`: `count`, `max(created_at)`, `max(id)`, tổng độ dài `note`
 * - `restock_items`: `count`, tổng `quantity`, `max(id)` theo đợt nhập
 * - `stock_moves`: `count`, tổng `quantity`, `max(id)` theo đợt
 * - `customers`: danh sách `id:social_name` của khách có đơn chưa huỷ trong đợt
 */
export async function computeCampaignExportFingerprint(db: DB, campaignId: number): Promise<string | null> {
  const campaign = await findCampaign(db, campaignId);
  if (!campaign) return null;

  const [prodAgg, orderAgg, itemAgg, batchAgg, restockItemAgg, legacyAgg, customerRows] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`count(*)`,
        activeCount: sql<number>`coalesce(sum(case when ${products.isActive} = 1 then 1 else 0 end), 0)`,
        maxUpdatedAt: sql<number>`coalesce(max(${products.updatedAt}), 0)`,
        maxId: sql<number>`coalesce(max(${products.id}), 0)`,
      })
      .from(products)
      .where(eq(products.campaignId, campaignId))
      .get(),
    db
      .select({
        totalCount: sql<number>`count(*)`,
        activeCount: sql<number>`coalesce(sum(case when ${orders.cancelledAt} is null then 1 else 0 end), 0)`,
        maxUpdatedAt: sql<number>`coalesce(max(${orders.updatedAt}), 0)`,
        maxCreatedAt: sql<number>`coalesce(max(${orders.createdAt}), 0)`,
        maxCancelledAt: sql<number>`coalesce(max(${orders.cancelledAt}), 0)`,
        maxId: sql<number>`coalesce(max(${orders.id}), 0)`,
        activeTotalSum: sql<number>`coalesce(sum(case when ${orders.cancelledAt} is null then ${orders.total} else 0 end), 0)`,
      })
      .from(orders)
      .where(eq(orders.campaignId, campaignId))
      .get(),
    db
      .select({
        totalCount: sql<number>`count(*)`,
        qtySum: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`,
        maxId: sql<number>`coalesce(max(${orderItems.id}), 0)`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(orders.campaignId, campaignId))
      .get(),
    db
      .select({
        totalCount: sql<number>`count(*)`,
        maxCreatedAt: sql<number>`coalesce(max(${restockBatches.createdAt}), 0)`,
        maxId: sql<number>`coalesce(max(${restockBatches.id}), 0)`,
        noteLenSum: sql<number>`coalesce(sum(length(coalesce(${restockBatches.note}, ''))), 0)`,
      })
      .from(restockBatches)
      .where(eq(restockBatches.campaignId, campaignId))
      .get(),
    db
      .select({
        totalCount: sql<number>`count(*)`,
        qtySum: sql<number>`coalesce(sum(${restockItems.quantity}), 0)`,
        maxId: sql<number>`coalesce(max(${restockItems.id}), 0)`,
      })
      .from(restockItems)
      .innerJoin(restockBatches, eq(restockBatches.id, restockItems.batchId))
      .where(eq(restockBatches.campaignId, campaignId))
      .get(),
    db
      .select({
        totalCount: sql<number>`count(*)`,
        qtySum: sql<number>`coalesce(sum(${stockMoves.quantity}), 0)`,
        maxId: sql<number>`coalesce(max(${stockMoves.id}), 0)`,
      })
      .from(stockMoves)
      .where(eq(stockMoves.campaignId, campaignId))
      .get(),
    db
      .selectDistinct({
        id: customers.id,
        socialName: customers.socialName,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(eq(orders.campaignId, campaignId), isNull(orders.cancelledAt)))
      .orderBy(asc(customers.id)),
  ]);

  const n = (v: unknown) => Number(v ?? 0);

  return JSON.stringify({
    c: [campaign.name, n(campaign.updatedAt)],
    p: [n(prodAgg?.totalCount), n(prodAgg?.activeCount), n(prodAgg?.maxUpdatedAt), n(prodAgg?.maxId)],
    o: [
      n(orderAgg?.totalCount),
      n(orderAgg?.activeCount),
      n(orderAgg?.maxUpdatedAt),
      n(orderAgg?.maxCreatedAt),
      n(orderAgg?.maxCancelledAt),
      n(orderAgg?.maxId),
      n(orderAgg?.activeTotalSum),
    ],
    oi: [n(itemAgg?.totalCount), n(itemAgg?.qtySum), n(itemAgg?.maxId)],
    rb: [n(batchAgg?.totalCount), n(batchAgg?.maxCreatedAt), n(batchAgg?.maxId), n(batchAgg?.noteLenSum)],
    ri: [n(restockItemAgg?.totalCount), n(restockItemAgg?.qtySum), n(restockItemAgg?.maxId)],
    sm: [n(legacyAgg?.totalCount), n(legacyAgg?.qtySum), n(legacyAgg?.maxId)],
    cu: customerRows.map((r) => `${r.id}:${r.socialName}`),
  });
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

async function postPayloadToAppsScript(
  appsScriptUrl: string,
  exportToken: string,
  payload: SheetsExportPayload,
): Promise<SheetsExportResult> {
  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: exportToken, ...payload }),
      redirect: "follow",
      signal: AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS),
    });
  } catch (err) {
    console.error("Failed to call Apps Script Web App:", err);
    const errName = typeof err === "object" && err !== null && "name" in err ? String(err.name) : "";
    if (errName === "TimeoutError" || errName === "AbortError") {
      throw new SheetsExportError(504, "Google Apps Script phản hồi quá lâu (quá 25 giây), vui lòng thử lại");
    }
    throw new SheetsExportError(502, "Không thể kết nối tới Google Apps Script");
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
      throw new SheetsExportError(
        502,
        "Apps Script chưa được cấp quyền truy cập Web App (403). Vui lòng mở script trên Google để cấp quyền một lần.",
      );
    }
    throw new SheetsExportError(
      502,
      parsed?.error || "Xuất Google Sheet thất bại, vui lòng kiểm tra lại cấu hình Apps Script",
    );
  }

  return {
    ok: true,
    spreadsheetUrl: parsed.spreadsheetUrl,
    ordersWritten: Number(parsed.ordersWritten ?? payload.orders.length),
    batchesWritten: Number(parsed.batchesWritten ?? payload.restocks.length),
  };
}

export async function exportCampaignToSheets(
  db: DB,
  env: SheetsEnvBindings,
  campaignId: number,
  opts?: { precomputedFingerprint?: string; now?: number },
): Promise<SheetsExportResult> {
  const appsScriptUrl = env.APPS_SCRIPT_URL?.trim();
  const exportToken = env.SHEETS_EXPORT_TOKEN?.trim();
  if (!appsScriptUrl || !exportToken) {
    throw new SheetsExportError(500, "Chưa cấu hình APPS_SCRIPT_URL hoặc SHEETS_EXPORT_TOKEN");
  }

  const persistMarker = canPersistSyncMarker(db);
  // Chụp fingerprint trước khi load/gửi payload để không bỏ sót thay đổi phát sinh trong lúc chờ Apps Script
  const fingerprint =
    opts?.precomputedFingerprint ?? (persistMarker ? await computeCampaignExportFingerprint(db, campaignId) : null);

  const payload = await loadCampaignExportPayload(db, campaignId);
  if (!payload) {
    throw new SheetsExportError(404, "Không tìm thấy đợt bán");
  }

  const result = await postPayloadToAppsScript(appsScriptUrl, exportToken, payload);

  if (persistMarker && fingerprint) {
    await saveSheetsSyncMarker(db, campaignId, {
      fingerprint,
      syncedAt: opts?.now ?? Date.now(),
      ordersWritten: result.ordersWritten,
      batchesWritten: result.batchesWritten,
      spreadsheetUrl: result.spreadsheetUrl,
    });
  }

  return result;
}

export interface CampaignSyncOutcome {
  campaignId: number;
  status: "skipped" | "synced" | "error";
  result?: SheetsExportResult;
  error?: string;
}

export async function syncCampaignIfChanged(
  db: DB,
  env: SheetsEnvBindings,
  campaignId: number,
  opts?: { now?: number },
): Promise<CampaignSyncOutcome> {
  try {
    const fingerprint = await computeCampaignExportFingerprint(db, campaignId);
    if (!fingerprint) {
      return { campaignId, status: "skipped" };
    }

    const marker = await getSheetsSyncMarker(db, campaignId);
    if (marker && marker.fingerprint === fingerprint) {
      return { campaignId, status: "skipped" };
    }

    const result = await exportCampaignToSheets(db, env, campaignId, {
      precomputedFingerprint: fingerprint,
      now: opts?.now,
    });
    return { campaignId, status: "synced", result };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[sheets-sync] Campaign ${campaignId} sync failed:`, message);
    return { campaignId, status: "error", error: message };
  }
}

export async function syncOpenCampaignsToSheets(
  db: DB,
  env: SheetsEnvBindings,
  opts?: { now?: number },
): Promise<CampaignSyncOutcome[]> {
  if (!env.APPS_SCRIPT_URL?.trim() || !env.SHEETS_EXPORT_TOKEN?.trim()) {
    console.warn("[sheets-sync] Skipping cron sync: missing APPS_SCRIPT_URL or SHEETS_EXPORT_TOKEN");
    return [];
  }

  const openCampaigns = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(eq(campaigns.isOpen, true))
    .orderBy(asc(campaigns.id));

  const outcomes: CampaignSyncOutcome[] = [];
  for (const c of openCampaigns) {
    outcomes.push(await syncCampaignIfChanged(db, env, c.id, opts));
  }
  return outcomes;
}
