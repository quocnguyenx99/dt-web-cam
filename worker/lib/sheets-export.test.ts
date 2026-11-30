import { describe, expect, it } from "vitest";
import {
  buildSheetsExportPayload,
  buildShortProductLabel,
  formatSheetFulfillmentLabel,
  formatSheetPaymentLabel,
  sanitizeSheetCell,
} from "./sheets-export";

describe("sheets-export helpers", () => {
  it("rút gọn tên sản phẩm + biến thể gọn gàng cho tiêu đề cột", () => {
    expect(buildShortProductLabel("Áo thun Concert", "Đen, Size L")).toBe("Áo thun Concert · Đen (L)");
    expect(buildShortProductLabel("Áo khoác", "Size XL")).toBe("Áo khoác · (XL)");
    expect(buildShortProductLabel("Lightstick", null)).toBe("Lightstick");
    expect(buildShortProductLabel("Túi tote", "Cơ bản")).toBe("Túi tote · Cơ bản");
  });

  it("nhãn nơi nhận và thanh toán khớp mẫu sheet", () => {
    expect(formatSheetFulfillmentLabel("concert_day3")).toBe("Day 3");
    expect(formatSheetFulfillmentLabel("concert_day4")).toBe("Day 4");
    expect(formatSheetFulfillmentLabel("sg_pickup")).toBe("Sài Gòn");
    expect(formatSheetFulfillmentLabel("sg_ship")).toBe("SG – ship");
    expect(formatSheetPaymentLabel("paid", "cash")).toBe("Tiền mặt");
    expect(formatSheetPaymentLabel("paid", "transfer")).toBe("Chuyển khoản");
    expect(formatSheetPaymentLabel("unpaid", null)).toBe("Chưa thu");
  });

  it("chặn formula injection cho chuỗi bắt đầu bằng =, +, -, @, \\t, \\r (kể cả có khoảng trắng đầu)", () => {
    expect(sanitizeSheetCell("=1+1")).toBe("'=1+1");
    expect(sanitizeSheetCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeSheetCell("-2+3")).toBe("'-2+3");
    expect(sanitizeSheetCell("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(sanitizeSheetCell("\t=HYPERLINK()")).toBe("'\t=HYPERLINK()");
    expect(sanitizeSheetCell("\r=1+1")).toBe("'\r=1+1");
    expect(sanitizeSheetCell("  =IMPORTXML()")).toBe("'  =IMPORTXML()");
    expect(sanitizeSheetCell("Áo thun Concert")).toBe("Áo thun Concert");
    expect(sanitizeSheetCell("")).toBe("");
  });
});

describe("buildSheetsExportPayload", () => {
  it("loại đơn huỷ, sắp xếp theo STT đơn tăng dần, tổng hợp nhu cầu & các lần nhập kho", () => {
    const payload = buildSheetsExportPayload({
      campaign: { id: 3, name: "ATVNCG2026" },
      generatedAt: 1_764_460_800_000,
      products: [
        { id: 10, name: "Áo thun", variant: "Đen, Size L", kind: "merch", collection: "Áo" },
        { id: 11, name: "Pack thẻ", variant: null, kind: "pack", collection: "Thẻ" },
        { id: 12, name: "Món không ai đặt", variant: null, kind: "merch", collection: null },
      ],
      orders: [
        {
          id: 2,
          code: 5,
          socialName: "@khach_b",
          total: 500_000,
          fulfillment: "sg_pickup",
          paymentStatus: "paid",
          paymentMethod: "transfer",
          status: "ready",
          cancelledAt: null,
        },
        {
          id: 1,
          code: 2,
          socialName: "@khach_a",
          total: 350_000,
          fulfillment: "concert_day3",
          paymentStatus: "unpaid",
          paymentMethod: null,
          status: "preparing",
          cancelledAt: null,
        },
        {
          id: 3,
          code: 3,
          socialName: "@khach_huy",
          total: 999_000,
          fulfillment: "concert_day4",
          paymentStatus: "paid",
          paymentMethod: "cash",
          status: "delivered",
          cancelledAt: 1_764_450_000_000,
        },
      ],
      orderItems: [
        { orderId: 1, productId: 10, name: "Áo thun – Đen, Size L", quantity: 1 },
        { orderId: 1, productId: 10, name: "Áo thun – Đen, Size L", quantity: 1 },
        { orderId: 2, productId: 11, name: "Pack thẻ", quantity: 3 },
        { orderId: 2, productId: null, name: "Món đã xoá", quantity: 1 },
        // Đơn #3 đã huỷ -> không cộng vào need
        { orderId: 3, productId: 10, name: "Áo thun – Đen, Size L", quantity: 9 },
        { orderId: 3, productId: 12, name: "Món không ai đặt", quantity: 4 },
      ],
      restockBatches: [
        { id: 20, batchNumber: 2, note: "Bổ sung", createdAt: 1_764_455_000_000 },
        { id: 19, batchNumber: 1, note: "Đợt đầu", createdAt: 1_764_450_000_000 },
      ],
      restockItems: [
        { batchId: 19, productId: 10, quantity: 1 },
        { batchId: 20, productId: 10, quantity: 2 },
        { batchId: 20, productId: 11, quantity: 3 },
      ],
      legacyMoves: [{ productId: 12, quantity: 1 }],
    });

    expect(payload.campaignName).toBe("ATVNCG2026");
    expect(payload.generatedAt).toBe(1_764_460_800_000);

    // Sắp xếp theo STT đơn (#2 rồi #5), bỏ đơn #3 đã huỷ; socialName @... được prefix ' chống formula injection
    expect(payload.orders.map((o) => o.code)).toEqual([2, 5]);
    expect(payload.orders[0]).toMatchObject({
      code: 2,
      socialName: "'@khach_a",
      quantities: { "10": 2 },
      extraItems: [],
      fulfillmentLabel: "Day 3",
      paymentLabel: "Chưa thu",
      statusLabel: "Đã tiếp nhận",
    });
    expect(payload.orders[1]).toMatchObject({
      code: 5,
      socialName: "'@khach_b",
      quantities: { "11": 3 },
      extraItems: [{ name: "Món đã xoá", quantity: 1 }],
      fulfillmentLabel: "Sài Gòn",
      paymentLabel: "Chuyển khoản",
      statusLabel: "Đã đủ hàng",
    });

    // Nhu cầu & đã mua theo từng sản phẩm
    expect(payload.products).toEqual([
      expect.objectContaining({ id: 10, shortLabel: "Áo thun · Đen (L)", need: 2, bought: 3 }),
      expect.objectContaining({ id: 11, shortLabel: "Pack thẻ", need: 3, bought: 3 }),
      expect.objectContaining({ id: 12, shortLabel: "Món không ai đặt", need: 0, bought: 1 }),
    ]);

    // Lần mua sắp xếp theo batchNumber tăng dần
    expect(payload.restocks).toEqual([
      { batchNumber: 1, label: "Lần mua 1", createdAt: 1_764_450_000_000, note: "Đợt đầu", quantities: { "10": 1 } },
      { batchNumber: 2, label: "Lần mua 2", createdAt: 1_764_455_000_000, note: "Bổ sung", quantities: { "10": 2, "11": 3 } },
    ]);
  });

  it("xuất đủ sản phẩm đang mở bán kể cả món chưa có đơn hoặc nhập kho (need = 0, bought = 0) và loại bỏ sản phẩm isActive = false", () => {
    const payload = buildSheetsExportPayload({
      campaign: { id: 3, name: "ATVNCG2026" },
      generatedAt: 1_764_460_800_000,
      products: [
        { id: 10, name: "Cờ cầm tay", variant: null, kind: "merch", collection: "Phụ kiện", isActive: true },
        { id: 11, name: "Món chưa ai đặt", variant: "Size M", kind: "merch", collection: "Áo", isActive: true },
        { id: 12, name: "Món đã ngừng bán", variant: null, kind: "merch", collection: "Áo", isActive: false },
      ],
      orders: [
        {
          id: 1,
          code: 1,
          socialName: "@fan_1",
          total: 200_000,
          fulfillment: "concert_day3",
          paymentStatus: "paid",
          paymentMethod: "cash",
          status: "pending",
          cancelledAt: null,
        },
      ],
      orderItems: [
        { orderId: 1, productId: 10, name: "Cờ cầm tay", quantity: 1 },
        // Đơn cũ còn chứa món đã ngừng bán -> giữ ở extraItems thay vì rớt mất dữ liệu
        { orderId: 1, productId: 12, name: "Món đã ngừng bán", quantity: 2 },
      ],
      restockBatches: [],
      restockItems: [],
    });

    expect(payload.products).toEqual([
      expect.objectContaining({ id: 10, shortLabel: "Cờ cầm tay", need: 1, bought: 0 }),
      expect.objectContaining({ id: 11, shortLabel: "Món chưa ai đặt · (M)", need: 0, bought: 0 }),
    ]);
    expect(payload.orders[0]?.quantities).toEqual({ "10": 1 });
    expect(payload.orders[0]?.extraItems).toEqual([{ name: "Món đã ngừng bán", quantity: 2 }]);
  });

  it("neutralize payload có công thức ở campaignName, sản phẩm, món ngoài danh mục và ghi chú kho", () => {
    const payload = buildSheetsExportPayload({
      campaign: { id: 1, name: "=HYPERLINK(\"https://evil.example\")" },
      generatedAt: 1_764_460_800_000,
      products: [
        { id: 1, name: "+SUM(A1:A2)", variant: "-A", kind: "merch", collection: "@col" },
      ],
      orders: [
        {
          id: 1,
          code: 1,
          socialName: "=IMPORTDATA(\"https://evil.example\")",
          total: 100_000,
          fulfillment: "concert_day3",
          paymentStatus: "unpaid",
          paymentMethod: null,
          status: "pending",
          cancelledAt: null,
        },
      ],
      orderItems: [
        { orderId: 1, productId: null, name: "\t=cmd|' /C calc'!A0", quantity: 1 },
      ],
      restockBatches: [
        { id: 1, batchNumber: 1, note: "\r-2+3", createdAt: 1_764_460_800_000 },
      ],
      restockItems: [],
    });

    expect(payload.campaignName).toBe("'=HYPERLINK(\"https://evil.example\")");
    expect(payload.products[0]).toMatchObject({
      name: "'+SUM(A1:A2)",
      variant: "'-A",
      shortLabel: "'+SUM(A1:A2) · -A",
      collection: "'@col",
    });
    expect(payload.orders[0]).toMatchObject({
      socialName: "'=IMPORTDATA(\"https://evil.example\")",
      extraItems: [{ name: "'\t=cmd|' /C calc'!A0", quantity: 1 }],
    });
    expect(payload.restocks[0]?.note).toBe("'\r-2+3");
  });
});
