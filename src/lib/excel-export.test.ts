import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildCampaignWorkbookBuffer } from "./excel-export";

describe("buildCampaignWorkbookBuffer", () => {
  it("tạo file .xlsx hợp lệ gồm đúng 2 tab Đơn Order và Kho với đầy đủ công thức và định dạng", async () => {
    const { filename, buffer } = await buildCampaignWorkbookBuffer({
      campaignName: "ATVNCG2026",
      generatedAt: Date.UTC(2026, 11, 1, 12, 0, 0),
      products: [
        {
          id: 1,
          name: "Lightstick",
          variant: null,
          shortLabel: "Lightstick",
          kind: "merch",
          collection: null,
          need: 3,
          bought: 2,
        },
      ],
      orders: [
        {
          code: 1,
          socialName: "'@nguoimua",
          quantities: { "1": 3 },
          extraItems: [],
          total: 450_000,
          fulfillment: "concert_day3",
          fulfillmentLabel: "Day 3",
          paymentStatus: "paid",
          paymentMethod: "cash",
          paymentLabel: "Tiền mặt",
          status: "preparing",
          statusLabel: "Đã tiếp nhận",
        },
      ],
      restocks: [
        {
          batchNumber: 1,
          label: "Lần mua 1",
          createdAt: Date.UTC(2026, 11, 1, 10, 0, 0),
          note: "Lần đầu",
          quantities: { "1": 2 },
        },
      ],
    });

    expect(filename).toBe("pickmerch-ATVNCG2026-20261201-1900.xlsx");
    expect(buffer.byteLength).toBeGreaterThan(1000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    expect(wb.worksheets.map((s) => s.name)).toEqual(["Đơn Order", "Kho"]);

    const ordersSheet = wb.getWorksheet("Đơn Order")!;
    expect(ordersSheet.getCell("A2").value).toBe("STT đơn");
    expect(ordersSheet.getCell("B3").value).toBe("@nguoimua");
    expect(ordersSheet.getCell("C4").value).toEqual({ formula: "SUM(C3:C3)", result: 3 });
    expect(ordersSheet.getCell("D4").value).toEqual({ formula: "SUM(D3:D3)", result: 450_000 });
    expect(ordersSheet.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 2 });

    const stockSheet = wb.getWorksheet("Kho")!;
    expect(stockSheet.getCell("A2").value).toBe("Chỉ tiêu");
    expect(stockSheet.getCell("B3").value).toBe(3);
    expect(stockSheet.getCell("B4").value).toEqual({ formula: "SUM(B6:B6)", result: 2 });
    expect(stockSheet.getCell("B5").value).toEqual({ formula: "B3-B4", result: 1 });
    expect(stockSheet.getCell("C5").value).toEqual({ formula: 'SUMIF(B5:B5,">0")', result: 1 });
    expect(stockSheet.views[0]).toMatchObject({ state: "frozen", xSplit: 1, ySplit: 2 });
  });
});
