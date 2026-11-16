import { describe, expect, it } from "vitest";
import { normalizeName } from "./normalize";
import { calcFee, calcTotals } from "./pricing";
import { buildVietQr, crc16, transferNote } from "./vietqr";

describe("normalizeName", () => {
  it("bỏ dấu, chữ thường, gộp khoảng trắng", () => {
    expect(normalizeName("  Linh   Nguyễn ")).toBe("linh nguyen");
    expect(normalizeName("ĐẶNG Thị Hồng")).toBe("dang thi hong");
    expect(normalizeName("linh nguyen")).toBe(normalizeName("Linh Nguyễn"));
  });
  it("giữ hậu tố phân biệt", () => {
    expect(normalizeName("Linh Nguyễn (Zalo)")).toBe("linh nguyen (zalo)");
    expect(normalizeName("Linh Nguyễn (Zalo)")).not.toBe(normalizeName("Linh Nguyễn"));
  });
});

describe("pricing", () => {
  it("phí theo món nhân tổng số lượng", () => {
    expect(calcFee("per_item", 5000, 3)).toBe(15000);
  });
  it("phí theo đơn cố định", () => {
    expect(calcFee("per_order", 20000, 7)).toBe(20000);
  });
  it("phí 0 thì không tính", () => {
    expect(calcFee("per_order", 0, 7)).toBe(0);
  });
  it("tổng tiền = tiền hàng + phí", () => {
    const t = calcTotals(
      [
        { unitPrice: 100000, quantity: 2 },
        { unitPrice: 50000, quantity: 1 },
      ],
      "per_item",
      10000,
    );
    expect(t).toEqual({ subtotal: 250000, quantity: 3, feeAmount: 30000, total: 280000 });
  });
  it("cộng phí ship khi đã có, chưa có (báo sau) thì không cộng", () => {
    const lines = [{ unitPrice: 100000, quantity: 1 }];
    expect(calcTotals(lines, "per_order", 0, 30000).total).toBe(130000);
    expect(calcTotals(lines, "per_order", 0, null).total).toBe(100000);
  });
});

describe("vietqr", () => {
  it("CRC-16/CCITT-FALSE đúng giá trị chuẩn", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
  it("chuỗi QR có đủ trường và CRC khớp", () => {
    const qr = buildVietQr({ bin: "970436", account: "0123456789", amount: 150000, note: "Đơn 27" });
    expect(qr.startsWith("000201010212")).toBe(true);
    expect(qr).toContain("0010A000000727");
    expect(qr).toContain("5406150000");
    expect(qr).toContain("5303704");
    expect(qr).toContain("0806DON 27");
    expect(qr.slice(-4)).toBe(crc16(qr.slice(0, -4)));
  });
  it("nội dung CK bỏ dấu và ký tự lạ", () => {
    expect(transferNote("Đơn #27 – Linh Nguyễn")).toBe("DON 27 LINH NGUYEN");
  });
});
