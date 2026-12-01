import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../types";
import { exportRoutes } from "./export";

function createTestApp(mockDb: unknown) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", mockDb as never);
    c.set("actor", "admin");
    await next();
  });
  app.route("/api/admin/export", exportRoutes);
  return app;
}

function chainableResult<T>(value: T) {
  const thenable = {
    from: vi.fn(() => thenable),
    innerJoin: vi.fn(() => thenable),
    where: vi.fn(() => thenable),
    orderBy: vi.fn(() => thenable),
    get: vi.fn().mockResolvedValue(value),
    then: (resolve: (v: T) => unknown, reject?: (err: unknown) => unknown) => Promise.resolve(value).then(resolve, reject),
  };
  return thenable;
}

describe("GET /api/admin/export/data", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trả 400 khi thiếu hoặc sai định dạng campaignId", async () => {
    const app = createTestApp({});
    const missing = await app.request("/api/admin/export/data", { method: "GET" }, {});
    expect(missing.status).toBe(400);

    const invalid = await app.request("/api/admin/export/data?campaignId=abc", { method: "GET" }, {});
    expect(invalid.status).toBe(400);
  });

  it("trả 404 khi không tìm thấy đợt bán", async () => {
    const selectMock = vi.fn().mockReturnValueOnce(chainableResult(undefined));
    const app = createTestApp({ select: selectMock });

    const res = await app.request("/api/admin/export/data?campaignId=999", { method: "GET" }, {});
    expect(res.status).toBe(404);
  });

  it("trả JSON payload đầy đủ ngay cả khi không cấu hình APPS_SCRIPT_URL hoặc SHEETS_EXPORT_TOKEN", async () => {
    const selectMock = vi
      .fn()
      // 1. findCampaign
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      // 2. products
      .mockReturnValueOnce(
        chainableResult([
          { id: 10, name: "Áo", variant: "Size L", kind: "merch", collection: null },
          { id: 11, name: "Cờ cầm tay", variant: null, kind: "merch", collection: null },
        ]),
      )
      // 3. orders
      .mockReturnValueOnce(
        chainableResult([
          {
            id: 1,
            code: 7,
            socialName: "@fan_excel",
            total: 250_000,
            fulfillment: "concert_day3",
            paymentStatus: "paid",
            paymentMethod: "transfer",
            status: "ready",
            cancelledAt: null,
          },
        ]),
      )
      // 4. orderItems
      .mockReturnValueOnce(chainableResult([{ orderId: 1, productId: 10, name: "Áo – Size L", quantity: 2 }]))
      // 5. restockBatches
      .mockReturnValueOnce(chainableResult([{ id: 5, batchNumber: 1, note: "Đợt 1", createdAt: 1_764_450_000_000 }]))
      // 6. legacyMoves
      .mockReturnValueOnce(chainableResult([]))
      // 7. restockItems
      .mockReturnValueOnce(chainableResult([{ batchId: 5, productId: 10, quantity: 1 }]));

    const app = createTestApp({ select: selectMock });

    const res = await app.request("/api/admin/export/data?campaignId=3", { method: "GET" }, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      campaignName: string;
      products: { id: number; need: number; bought: number }[];
      orders: { code: number; socialName: string }[];
      restocks: { batchNumber: number; quantities: Record<string, number> }[];
    };

    expect(body.campaignName).toBe("ATVNCG2026");
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0]).toMatchObject({ code: 7, socialName: "'@fan_excel" });
    expect(body.products).toEqual([
      expect.objectContaining({ id: 10, need: 2, bought: 1 }),
      expect.objectContaining({ id: 11, need: 0, bought: 0 }),
    ]);
    expect(body.restocks).toEqual([
      expect.objectContaining({ batchNumber: 1, quantities: { "10": 1 } }),
    ]);
  });
});

describe("GET /api/admin/export/status", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trả 400 khi thiếu campaignId và 404 khi không có đợt bán", async () => {
    const app = createTestApp({ select: vi.fn().mockReturnValueOnce(chainableResult(undefined)) });
    const missing = await app.request("/api/admin/export/status", { method: "GET" }, {});
    expect(missing.status).toBe(400);

    const notFound = await app.request("/api/admin/export/status?campaignId=99", { method: "GET" }, {});
    expect(notFound.status).toBe(404);
  });

  it("trả syncedAt = null khi chưa sync và trả trạng thái đã lưu khi có marker", async () => {
    const selectMock = vi
      .fn()
      // Lần 1: chưa có marker
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      .mockReturnValueOnce(chainableResult(undefined))
      // Lần 2: đã có marker
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      .mockReturnValueOnce(
        chainableResult({
          key: "sheets_sync:3",
          value: JSON.stringify({
            fingerprint: "fp-1",
            syncedAt: 1_764_500_000_000,
            ordersWritten: 15,
            batchesWritten: 2,
            spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
          }),
        }),
      );

    const app = createTestApp({ select: selectMock });

    const resEmpty = await app.request("/api/admin/export/status?campaignId=3", { method: "GET" }, {});
    expect(resEmpty.status).toBe(200);
    expect(await resEmpty.json()).toEqual({
      campaignId: 3,
      syncedAt: null,
      ordersWritten: null,
      batchesWritten: null,
      spreadsheetUrl: null,
    });

    const resFilled = await app.request("/api/admin/export/status?campaignId=3", { method: "GET" }, {});
    expect(resFilled.status).toBe(200);
    expect(await resFilled.json()).toEqual({
      campaignId: 3,
      syncedAt: 1_764_500_000_000,
      ordersWritten: 15,
      batchesWritten: 2,
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
    });
  });
});

describe("POST /api/admin/export/sheets", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trả 400 khi thiếu campaignId", async () => {
    const app = createTestApp({});
    const res = await app.request(
      "/api/admin/export/sheets",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
      { APPS_SCRIPT_URL: "https://example.com/exec", SHEETS_EXPORT_TOKEN: "secret" },
    );
    expect(res.status).toBe(400);
  });

  it("trả 500 khi thiếu cấu hình APPS_SCRIPT_URL hoặc SHEETS_EXPORT_TOKEN", async () => {
    const app = createTestApp({});
    const res = await app.request(
      "/api/admin/export/sheets",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaignId: 3 }),
      },
      {},
    );
    expect(res.status).toBe(500);
  });

  it("gửi payload lên Apps Script Web App kèm AbortSignal timeout và trả spreadsheetUrl (giữ cả sản phẩm chưa có đơn với need = 0, bought = 0)", async () => {
    const selectMock = vi
      .fn()
      // 1. findCampaign
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      // 2. products
      .mockReturnValueOnce(
        chainableResult([
          { id: 10, name: "Áo", variant: "Size L", kind: "merch", collection: null },
          { id: 11, name: "Món chưa ai đặt", variant: null, kind: "merch", collection: null },
        ]),
      )
      // 3. orders
      .mockReturnValueOnce(
        chainableResult([
          {
            id: 1,
            code: 1,
            socialName: "@test",
            total: 250000,
            fulfillment: "concert_day3",
            paymentStatus: "paid",
            paymentMethod: "cash",
            status: "ready",
            cancelledAt: null,
          },
        ]),
      )
      // 4. orderItems
      .mockReturnValueOnce(chainableResult([{ orderId: 1, productId: 10, name: "Áo – Size L", quantity: 1 }]))
      // 5. restockBatches
      .mockReturnValueOnce(chainableResult([]))
      // 6. legacyMoves
      .mockReturnValueOnce(chainableResult([]));

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
          ordersWritten: 1,
          batchesWritten: 0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const app = createTestApp({ select: selectMock });

    const res = await app.request(
      "/api/admin/export/sheets",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaignId: 3 }),
      },
      { APPS_SCRIPT_URL: "https://script.google.com/macros/s/demo/exec", SHEETS_EXPORT_TOKEN: "tok-123" },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
      ordersWritten: 1,
      batchesWritten: 0,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://script.google.com/macros/s/demo/exec");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse(String(init?.body));
    expect(sent.token).toBe("tok-123");
    expect(sent.campaignName).toBe("ATVNCG2026");
    expect(sent.orders).toHaveLength(1);
    expect(sent.products).toEqual([
      expect.objectContaining({ id: 10, shortLabel: "Áo · (L)", need: 1, bought: 0 }),
      expect.objectContaining({ id: 11, shortLabel: "Món chưa ai đặt", need: 0, bought: 0 }),
    ]);
  });

  it("trả 504 với thông báo rõ ràng khi Apps Script quá thời gian chờ (TimeoutError)", async () => {
    const selectMock = vi
      .fn()
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]));

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

    const app = createTestApp({ select: selectMock });

    const res = await app.request(
      "/api/admin/export/sheets",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaignId: 3 }),
      },
      { APPS_SCRIPT_URL: "https://script.google.com/macros/s/demo/exec", SHEETS_EXPORT_TOKEN: "tok-123" },
    );

    expect(res.status).toBe(504);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("25 giây");
  });

  it("trả 502 với thông báo rõ ràng khi Apps Script trả 403 chưa cấp quyền", async () => {
    const selectMock = vi
      .fn()
      .mockReturnValueOnce(chainableResult({ id: 3, name: "ATVNCG2026" }))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]))
      .mockReturnValueOnce(chainableResult([]));

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<html><title>Truy cập bị từ chối</title></html>", { status: 403 }),
    );

    const app = createTestApp({ select: selectMock });

    const res = await app.request(
      "/api/admin/export/sheets",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaignId: 3 }),
      },
      { APPS_SCRIPT_URL: "https://script.google.com/macros/s/demo/exec", SHEETS_EXPORT_TOKEN: "tok-123" },
    );

    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("403");
  });
});
