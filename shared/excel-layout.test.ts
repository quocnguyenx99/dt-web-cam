import { describe, expect, it } from "vitest";
import {
  buildExcelFilename,
  buildOrdersSheetLayout,
  buildStockSheetLayout,
  colToLetter,
  formatVietnamDateTime,
  SHEET_ORDERS_NAME,
  SHEET_STOCK_NAME,
} from "./excel-layout";
import type { SheetsExportPayload } from "./types";

const sampleGeneratedAt = Date.UTC(2026, 11, 1, 17, 30, 0); // 2026-12-01 17:30 UTC -> 2026-12-02 00:30 UTC+7

const samplePayload: SheetsExportPayload = {
  campaignName: "ATVNCG2026",
  generatedAt: sampleGeneratedAt,
  products: [
    {
      id: 10,
      name: "Áo thun",
      variant: "Đen, Size L",
      shortLabel: "Áo thun · Đen (L)",
      kind: "merch",
      collection: "Áo",
      need: 5,
      bought: 3,
    },
    {
      id: 11,
      name: "Pack thẻ",
      variant: null,
      shortLabel: "Pack thẻ",
      kind: "pack",
      collection: "Thẻ",
      need: 2,
      bought: 4,
    },
  ],
  orders: [
    {
      code: 5,
      socialName: "'@khach_b",
      quantities: { "10": 3 },
      extraItems: [{ name: "Món ngoài danh mục", quantity: 1 }],
      total: 500_000,
      fulfillment: "sg_pickup",
      fulfillmentLabel: "Sài Gòn",
      paymentStatus: "paid",
      paymentMethod: "transfer",
      paymentLabel: "Chuyển khoản",
      status: "ready",
      statusLabel: "Đã đủ hàng",
    },
    {
      code: 2,
      socialName: "'@khach_a",
      quantities: { "10": 2, "11": 2 },
      extraItems: [],
      total: 350_000,
      fulfillment: "concert_day3",
      fulfillmentLabel: "Day 3",
      paymentStatus: "unpaid",
      paymentMethod: null,
      paymentLabel: "Chưa thu",
      status: "preparing",
      statusLabel: "Đã tiếp nhận",
    },
  ],
  restocks: [
    {
      batchNumber: 2,
      label: "Lần mua 2",
      createdAt: Date.UTC(2026, 11, 1, 10, 0, 0), // 17:00 01/12/2026 UTC+7
      note: "Bổ sung",
      quantities: { "11": 4 },
    },
    {
      batchNumber: 1,
      label: "Lần mua 1",
      createdAt: Date.UTC(2026, 11, 1, 8, 15, 0), // 15:15 01/12/2026 UTC+7
      note: null,
      quantities: { "10": 2 },
    },
  ],
};

describe("excel-layout helpers", () => {
  it("định dạng thời gian & tên file theo múi giờ Việt Nam (UTC+7)", () => {
    expect(formatVietnamDateTime(sampleGeneratedAt)).toBe("00:30 02/12/2026");
    expect(buildExcelFilename("ATVNCG 2026 / Đợt 1", sampleGeneratedAt)).toBe("pickmerch-ATVNCG-2026-Đợt-1-20261202-0030.xlsx");
    expect(colToLetter(1)).toBe("A");
    expect(colToLetter(26)).toBe("Z");
    expect(colToLetter(27)).toBe("AA");
  });

  it("dựng layout tab Đơn Order khớp mẫu Google Sheet (cột, công thức SUM, sort theo code, extra items, freeze)", () => {
    const layout = buildOrdersSheetLayout(samplePayload);

    expect(layout.sheetName).toBe(SHEET_ORDERS_NAME);
    expect(layout.frozenRows).toBe(2);
    expect(layout.frozenCols).toBe(2);
    expect(layout.totalCols).toBe(9); // 2 + 3 product/extra cols + 4

    expect(layout.rows[0]).toEqual([
      "Cập nhật lúc 00:30 02/12/2026",
      "",
      "Số lượng sp đặt mua",
      "",
      "",
      "ATVNCG2026",
      "",
      "",
      "",
    ]);
    expect(layout.rows[1]).toEqual([
      "STT đơn",
      "Tên threads",
      "Áo thun · Đen (L)",
      "Pack thẻ",
      "Món ngoài danh mục",
      "Tổng tiền",
      "Nơi nhận",
      "Tiền mặt/ CK",
      "Trạng thái",
    ]);

    // Sắp theo STT đơn tăng dần (#2 rồi #5) và bỏ dấu ' đầu của @handle
    expect(layout.rows[2]).toEqual([2, "@khach_a", 2, 2, 0, 350_000, "Day 3", "Chưa thu", "Đã tiếp nhận"]);
    expect(layout.rows[3]).toEqual([5, "@khach_b", 3, 0, 1, 500_000, "Sài Gòn", "Chuyển khoản", "Đã đủ hàng"]);

    // Dòng tổng cộng
    expect(layout.totalsRowIndex).toBe(5);
    expect(layout.rows[4]).toEqual([
      "2 đơn",
      "Tổng cộng",
      { formula: "SUM(C3:C4)", result: 5 },
      { formula: "SUM(D3:D4)", result: 2 },
      { formula: "SUM(E3:E4)", result: 1 },
      { formula: "SUM(F3:F4)", result: 850_000 },
      "",
      "",
      "",
    ]);

    expect(layout.merges).toEqual([
      { startRow: 1, startCol: 1, endRow: 1, endCol: 2 },
      { startRow: 1, startCol: 3, endRow: 1, endCol: 5 },
      { startRow: 1, startCol: 6, endRow: 1, endCol: 9 },
    ]);
  });

  it("dựng layout tab Đơn Order khi chưa có đơn nào", () => {
    const layout = buildOrdersSheetLayout({
      ...samplePayload,
      orders: [],
    });

    expect(layout.totalsRowIndex).toBeNull();
    expect(layout.rows[2]).toEqual(["", "Chưa có đơn hàng nào", "", "", "", "", "", ""]);
  });

  it("dựng layout tab Kho khớp mẫu Google Sheet (cần mua, đã mua, còn thiếu SUMIF, các lần nhập & nhập trước đó)", () => {
    const layout = buildStockSheetLayout(samplePayload);

    expect(layout.sheetName).toBe(SHEET_STOCK_NAME);
    expect(layout.isEmptyProducts).toBe(false);
    expect(layout.frozenRows).toBe(2);
    expect(layout.frozenCols).toBe(1);
    expect(layout.totalCols).toBe(4); // Chỉ tiêu | Áo | Pack | Tổng

    expect(layout.rows[0]).toEqual(["Kho hàng – ATVNCG2026", "Cập nhật lúc 00:30 02/12/2026", "", ""]);
    expect(layout.rows[1]).toEqual(["Chỉ tiêu", "Áo thun · Đen (L)", "Pack thẻ", "Tổng"]);

    // Áo: need=5, batches=2+0=2, legacy=3-2=1 -> bought=3, missing=2
    // Pack: need=2, batches=0+4=4 -> bought=4, missing=-2 (dư 2)
    // Tổng Còn thiếu = SUMIF(>0) = 2 (không trừ âm của Pack!)
    expect(layout.rows[2]).toEqual(["Số lượng cần mua", 5, 2, { formula: "SUM(B3:C3)", result: 7 }]);
    expect(layout.rows[3]).toEqual([
      "Số lượng đã mua",
      { formula: "SUM(B6:B8)", result: 3 },
      { formula: "SUM(C6:C8)", result: 4 },
      { formula: "SUM(B4:C4)", result: 7 },
    ]);
    expect(layout.rows[4]).toEqual([
      "Còn thiếu",
      { formula: "B3-B4", result: 2 },
      { formula: "C3-C4", result: -2 },
      { formula: 'SUMIF(B5:C5,">0")', result: 2 },
    ]);

    expect(layout.rows[5]).toEqual(["Lần mua 1", 2, 0, { formula: "SUM(B6:C6)", result: 2 }]);
    expect(layout.rows[6]).toEqual(["Lần mua 2", 0, 4, { formula: "SUM(B7:C7)", result: 4 }]);
    expect(layout.rows[7]).toEqual(["Nhập trước đó", 1, 0, { formula: "SUM(B8:C8)", result: 1 }]);

    expect(layout.batchRowsMeta).toEqual([
      { rowIndex: 6, label: "Lần mua 1", noteText: "15:15 01/12/2026" },
      { rowIndex: 7, label: "Lần mua 2", noteText: "17:00 01/12/2026 — Bổ sung" },
      { rowIndex: 8, label: "Nhập trước đó", noteText: "Dữ liệu tồn kho cũ (stock_moves)" },
    ]);
    expect(layout.merges).toEqual([{ startRow: 1, startCol: 2, endRow: 1, endCol: 4 }]);
  });

  it("dựng layout tab Kho khi đợt bán chưa có sản phẩm", () => {
    const layout = buildStockSheetLayout({
      ...samplePayload,
      products: [],
    });

    expect(layout.isEmptyProducts).toBe(true);
    expect(layout.rows).toEqual([
      ["Kho hàng – ATVNCG2026", "Cập nhật lúc 00:30 02/12/2026"],
      ["Chỉ tiêu", "Chưa có sản phẩm nào trong đợt bán"],
    ]);
  });
});
