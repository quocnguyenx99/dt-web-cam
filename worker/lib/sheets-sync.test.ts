/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  campaigns,
  customers,
  orderItems,
  orders,
  products,
  restockBatches,
  restockItems,
} from "../db/schema";
import { createDb } from "./db";
import {
  computeCampaignExportFingerprint,
  exportCampaignToSheets,
  getSheetsSyncMarker,
  getSheetsSyncStatus,
} from "./sheets-sync";

function createInMemoryD1() {
  const sqlite = new DatabaseSync(":memory:");
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of sqlFiles) {
    const raw = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    for (const stmt of raw.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
  }

  const runStatement = (sqlText: string, params: unknown[]) => {
    const normalized = params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p ?? null)) as (
      | string
      | number
      | bigint
      | Uint8Array
      | null
    )[];
    const stmt = sqlite.prepare(sqlText);
    const trimmed = sqlText.trimStart().toUpperCase();
    const returnsRows = trimmed.startsWith("SELECT") || /\bRETURNING\b/i.test(sqlText);
    if (returnsRows) {
      return stmt.all(...normalized) as Record<string, unknown>[];
    }
    stmt.run(...normalized);
    return [] as Record<string, unknown>[];
  };

  const makeBound = (sqlText: string, params: unknown[]) => ({
    _sql: sqlText,
    _params: params,
    async all() {
      return { results: runStatement(sqlText, params), success: true, meta: {} };
    },
    async first() {
      return runStatement(sqlText, params)[0] ?? null;
    },
    async run() {
      return { results: runStatement(sqlText, params), success: true, meta: {} };
    },
    async raw() {
      return runStatement(sqlText, params).map((row) => Object.values(row));
    },
  });

  const d1 = {
    prepare(sqlText: string) {
      const unbound = makeBound(sqlText, []);
      return {
        ...unbound,
        bind(...params: unknown[]) {
          return makeBound(sqlText, params);
        },
      };
    },
    async batch(statements: ReturnType<typeof makeBound>[]) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const out = statements.map((s) => ({
          results: runStatement(s._sql, s._params),
          success: true,
          meta: {},
        }));
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };

  return { sqlite, d1: d1 as unknown as D1Database };
}

const syncEnv = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/demo/exec",
  SHEETS_EXPORT_TOKEN: "tok-sync-test",
};

function mockAppsScriptSuccess(spreadsheetUrl = "https://docs.google.com/spreadsheets/d/sheet-sync/edit") {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      orders?: unknown[];
      restocks?: unknown[];
    };
    return new Response(
      JSON.stringify({
        ok: true,
        spreadsheetUrl,
        ordersWritten: body.orders?.length ?? 0,
        batchesWritten: body.restocks?.length ?? 0,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
}

async function seedCampaign(db: ReturnType<typeof createDb>, opts?: { isOpen?: boolean; name?: string }) {
  const campaign = await db
    .insert(campaigns)
    .values({ name: opts?.name ?? "Concert Sync", isOpen: opts?.isOpen ?? true })
    .returning()
    .get();
  const product = await db
    .insert(products)
    .values({
      campaignId: campaign.id,
      name: "Áo",
      variant: "Size L",
      kind: "merch",
      price: 250_000,
    })
    .returning()
    .get();
  const handle = `fan_sync_${campaign.id}`;
  const customer = await db
    .insert(customers)
    .values({
      socialName: `@${handle}`,
      nameNormalized: handle,
      platform: "facebook",
    })
    .returning()
    .get();
  const order = await db
    .insert(orders)
    .values({
      code: 100 + campaign.id,
      accessKey: `key-${campaign.id}`,
      campaignId: campaign.id,
      customerId: customer.id,
      status: "preparing",
      fulfillment: "concert_day3",
      subtotal: 250_000,
      total: 250_000,
      createdAt: 1_764_000_000_000,
      updatedAt: 1_764_000_000_000,
    })
    .returning()
    .get();
  await db.insert(orderItems).values({
    orderId: order.id,
    productId: product.id,
    productKind: "merch",
    name: "Áo – Size L",
    unitPrice: 250_000,
    quantity: 1,
    lineTotal: 250_000,
  });
  return { campaign, product, customer, order };
}

describe("sheets-sync manual export & fingerprint", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("xuất tay exportCampaignToSheets ghi marker và getSheetsSyncStatus trả về đúng trạng thái", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const { campaign } = await seedCampaign(db);
    const fetchSpy = mockAppsScriptSuccess();

    const result = await exportCampaignToSheets(db, syncEnv, campaign.id, { now: 1_764_100_000_000 });
    expect(result.ok).toBe(true);
    expect(result.ordersWritten).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const status = await getSheetsSyncStatus(db, campaign.id);
    expect(status).toEqual({
      campaignId: campaign.id,
      syncedAt: 1_764_100_000_000,
      ordersWritten: 1,
      batchesWritten: 0,
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-sync/edit",
    });
  });

  it("đổi fingerprint khi cập nhật đơn, huỷ đơn, sửa tên khách, thêm/sửa kho hoặc sửa sản phẩm", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const { campaign, product, customer, order } = await seedCampaign(db);

    const fp0 = await computeCampaignExportFingerprint(db, campaign.id);

    // 1. Đổi trạng thái đơn (ready)
    await db.update(orders).set({ status: "ready", updatedAt: 2_000 }).where(eq(orders.id, order.id));
    const fp1 = await computeCampaignExportFingerprint(db, campaign.id);
    expect(fp1).not.toBe(fp0);

    // 2. Thêm lần nhập kho
    const batch = await db
      .insert(restockBatches)
      .values({ campaignId: campaign.id, batchNumber: 1, note: "Đợt 1", createdAt: 3_000 })
      .returning()
      .get();
    await db.insert(restockItems).values({ batchId: batch.id, productId: product.id, quantity: 2 });
    const fp2 = await computeCampaignExportFingerprint(db, campaign.id);
    expect(fp2).not.toBe(fp1);

    // 3. Đổi tên socialName của khách
    await db.update(customers).set({ socialName: "@fan_renamed" }).where(eq(customers.id, customer.id));
    const fp3 = await computeCampaignExportFingerprint(db, campaign.id);
    expect(fp3).not.toBe(fp2);

    // 4. Sửa sản phẩm
    await db.update(products).set({ variant: "Size XL", updatedAt: 5_000 }).where(eq(products.id, product.id));
    const fp4 = await computeCampaignExportFingerprint(db, campaign.id);
    expect(fp4).not.toBe(fp3);

    // 5. Huỷ đơn -> payload chỉ còn 0 đơn hoạt động
    await db
      .update(orders)
      .set({ cancelledAt: 6_000, updatedAt: 6_000 })
      .where(eq(orders.id, order.id));
    const fp5 = await computeCampaignExportFingerprint(db, campaign.id);
    expect(fp5).not.toBe(fp4);
  });

  it("khi Apps Script lỗi (502) không cập nhật marker đã lưu trước đó", async () => {
    const { d1 } = createInMemoryD1();
    const db = createDb(d1);
    const { campaign, order } = await seedCampaign(db);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-sync/edit",
            ordersWritten: 1,
            batchesWritten: 0,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response("Upstream error", { status: 502 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-sync/edit",
            ordersWritten: 1,
            batchesWritten: 0,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    await exportCampaignToSheets(db, syncEnv, campaign.id, { now: 1_000 });
    const markerBefore = await getSheetsSyncMarker(db, campaign.id);
    expect(markerBefore?.syncedAt).toBe(1_000);

    // Thay đổi đơn -> xuất lần này lỗi 502
    await db.update(orders).set({ status: "ready", updatedAt: 2_000 }).where(eq(orders.id, order.id));
    await expect(exportCampaignToSheets(db, syncEnv, campaign.id, { now: 2_000 })).rejects.toThrow();

    // Marker vẫn giữ fingerprint & timestamp cũ
    const markerAfterFail = await getSheetsSyncMarker(db, campaign.id);
    expect(markerAfterFail).toEqual(markerBefore);

    // Xuất lại thành công -> marker cập nhật
    const retried = await exportCampaignToSheets(db, syncEnv, campaign.id, { now: 3_000 });
    expect(retried.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const markerAfterRetry = await getSheetsSyncMarker(db, campaign.id);
    expect(markerAfterRetry?.syncedAt).toBe(3_000);
    expect(markerAfterRetry?.fingerprint).toBe(await computeCampaignExportFingerprint(db, campaign.id));
  });
});
