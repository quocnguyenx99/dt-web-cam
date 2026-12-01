import { Hono } from "hono";
import type { SheetsExportPayload, SheetsSyncStatus } from "../../shared/types";
import { findCampaign } from "../lib/db";
import {
  exportCampaignToSheets,
  getSheetsSyncStatus,
  loadCampaignExportPayload,
  SheetsExportError,
} from "../lib/sheets-sync";
import { parseId } from "../lib/validate";
import type { AppEnv } from "../types";

export { loadCampaignExportPayload };

function parseCampaignId(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  return parseId(String(raw ?? ""));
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
  .get("/status", async (c) => {
    const campaignId = parseCampaignId(c.req.query("campaignId") ?? "");
    if (!campaignId) {
      return c.json({ error: "Vui lòng chọn đợt bán" }, 400);
    }

    const db = c.var.db;
    const campaign = await findCampaign(db, campaignId);
    if (!campaign) {
      return c.json({ error: "Không tìm thấy đợt bán" }, 404);
    }

    const status = await getSheetsSyncStatus(db, campaignId);
    return c.json<SheetsSyncStatus>(status);
  })
  .post("/sheets", async (c) => {
    const body = (await c.req.json<{ campaignId?: unknown }>().catch(() => null)) ?? {};
    const campaignId = parseCampaignId(body.campaignId ?? c.req.query("campaignId") ?? "");

    if (!campaignId) {
      return c.json({ error: "Vui lòng chọn đợt bán cần xuất" }, 400);
    }

    try {
      const result = await exportCampaignToSheets(c.var.db, c.env, campaignId);
      return c.json(result);
    } catch (err) {
      if (err instanceof SheetsExportError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });
