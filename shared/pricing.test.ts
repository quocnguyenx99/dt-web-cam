import { describe, expect, it } from "vitest";
import { normalizeName } from "./normalize";
import { calcDiscount, calcFee, calcTotals } from "./pricing";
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
  it("phí theo món nhân tổng số lượng (legacy)", () => {
    expect(calcFee("per_item", 5000, 3)).toBe(15000);
  });
  it("phí theo đơn cố định (legacy)", () => {
    expect(calcFee("per_order", 20000, 7)).toBe(20000);
  });
  it("phí 0 thì không tính", () => {
    expect(calcFee("per_order", 0, 7)).toBe(0);
    expect(calcFee("per_item", 0, 5)).toBe(0);
  });
  it("khuyến mãi tự động cho đơn mới đã tắt (luôn trả về 0)", () => {
    expect(calcDiscount(0)).toBe(0);
    expect(calcDiscount(1)).toBe(0);
    expect(calcDiscount(3)).toBe(0);
    expect(calcDiscount(4)).toBe(0);
    expect(calcDiscount(5)).toBe(0);
    expect(calcDiscount(10)).toBe(0);
  });
  it("tổng tiền đơn mới (phí = 0) với < 4 món không giảm giá", () => {
    const t = calcTotals([
      { unitPrice: 120000, quantity: 2 },
      { unitPrice: 150000, quantity: 1 },
    ]);
    expect(t).toEqual({ subtotal: 390000, quantity: 3, feeAmount: 0, discountAmount: 0, total: 390000 });
  });
  it("tổng tiền đơn mới từ 4 món trở lên không còn giảm 20.000đ", () => {
    const four = calcTotals([
      { unitPrice: 120000, quantity: 3 },
      { unitPrice: 150000, quantity: 1 },
    ]);
    expect(four).toEqual({ subtotal: 510000, quantity: 4, feeAmount: 0, discountAmount: 0, total: 510000 });

    const five = calcTotals([{ unitPrice: 120000, quantity: 5 }]);
    expect(five).toEqual({ subtotal: 600000, quantity: 5, feeAmount: 0, discountAmount: 0, total: 600000 });
  });
  it("giữ nguyên discountAmount đã lưu khi truyền preservedDiscount (sửa đơn cũ)", () => {
    const t = calcTotals([{ unitPrice: 120000, quantity: 4 }], "per_item", 0, null, 20000);
    expect(t).toEqual({ subtotal: 480000, quantity: 4, feeAmount: 0, discountAmount: 20000, total: 460000 });
  });
  it("giữ tương thích khi preservedDiscount lớn hơn subtotal thì tổng không bị âm", () => {
    const t = calcTotals([{ unitPrice: 1000, quantity: 4 }], "per_item", 0, null, 20000);
    expect(t).toEqual({ subtotal: 4000, quantity: 4, feeAmount: 0, discountAmount: 20000, total: 0 });
  });
  it("giữ tương thích đơn cũ có phí cam", () => {
    const t = calcTotals(
      [
        { unitPrice: 100000, quantity: 2 },
        { unitPrice: 50000, quantity: 1 },
      ],
      "per_item",
      10000,
    );
    expect(t).toEqual({ subtotal: 250000, quantity: 3, feeAmount: 30000, discountAmount: 0, total: 280000 });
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
