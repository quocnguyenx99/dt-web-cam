import { describe, expect, it } from "vitest";
import { PUBLIC_FULFILLMENTS } from "./constants";
import { campaignInputSchema, createOrderSchema, safeHttpUrl, settingsSchema, updateOrderSchema } from "./schemas";

describe("safeHttpUrl & URL validation trong schemas", () => {
  it("safeHttpUrl chỉ giữ http:// và https://, trả null cho protocol khác hoặc chuỗi lỗi", () => {
    expect(safeHttpUrl("https://www.threads.com/@raspberrycardinal")).toBe("https://www.threads.com/@raspberrycardinal");
    expect(safeHttpUrl(" http://maps.google.com/?q=1,2 ")).toBe("http://maps.google.com/?q=1,2");
    expect(safeHttpUrl("HTTPS://EXAMPLE.COM/path")).toBe("HTTPS://EXAMPLE.COM/path");
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl("   ")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("JAVASCRIPT:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("vbscript:msgbox(1)")).toBeNull();
    expect(safeHttpUrl("ftp://files.example.com/a")).toBeNull();
    expect(safeHttpUrl("/relative/path")).toBeNull();
  });

  it("settingsSchema.contactUrl chấp nhận http(s) hoặc rỗng, từ chối javascript:/data:/ftp:", () => {
    const base = { shopName: "Pick merch" };
    expect(settingsSchema.parse({ ...base, contactUrl: "https://threads.com/@shop" }).contactUrl).toBe("https://threads.com/@shop");
    expect(settingsSchema.parse({ ...base, contactUrl: "http://example.com" }).contactUrl).toBe("http://example.com");
    expect(settingsSchema.parse({ ...base, contactUrl: "" }).contactUrl).toBeNull();
    expect(settingsSchema.parse({ ...base, contactUrl: null }).contactUrl).toBeNull();
    expect(settingsSchema.parse(base).contactUrl).toBeNull();

    expect(settingsSchema.safeParse({ ...base, contactUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...base, contactUrl: "data:text/html,hi" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...base, contactUrl: "ftp://example.com" }).success).toBe(false);
  });

  it("campaignInputSchema.pickupMapsUrl chấp nhận http(s) hoặc rỗng, từ chối javascript:/data:/relative", () => {
    const base = { name: "ATVNCG" };
    expect(campaignInputSchema.parse({ ...base, pickupMapsUrl: "https://maps.app.goo.gl/abc" }).pickupMapsUrl).toBe(
      "https://maps.app.goo.gl/abc",
    );
    expect(campaignInputSchema.parse({ ...base, pickupMapsUrl: "" }).pickupMapsUrl).toBeNull();
    expect(campaignInputSchema.parse({ ...base, pickupMapsUrl: null }).pickupMapsUrl).toBeNull();

    expect(campaignInputSchema.safeParse({ ...base, pickupMapsUrl: "javascript:alert(document.cookie)" }).success).toBe(false);
    expect(campaignInputSchema.safeParse({ ...base, pickupMapsUrl: "data:text/plain,abc" }).success).toBe(false);
    expect(campaignInputSchema.safeParse({ ...base, pickupMapsUrl: "/concert-map" }).success).toBe(false);
  });
});

describe("admin order fulfillment schemas", () => {
  const baseOrder = {
    campaignId: 1,
    customerId: 1,
    items: [{ productId: 1, quantity: 1 }],
  };

  it("createOrderSchema chỉ chấp nhận PUBLIC_FULFILLMENTS, từ chối concert và sg_ship", () => {
    for (const f of PUBLIC_FULFILLMENTS) {
      expect(createOrderSchema.safeParse({ ...baseOrder, fulfillment: f }).success).toBe(true);
    }
    expect(createOrderSchema.safeParse({ ...baseOrder, fulfillment: "concert" }).success).toBe(false);
    expect(
      createOrderSchema.safeParse({
        ...baseOrder,
        fulfillment: "sg_ship",
        recipientName: "A",
        recipientPhone: "0901234567",
        recipientAddress: "Q1",
      }).success,
    ).toBe(false);
  });

  it("updateOrderSchema vẫn chấp nhận giá trị cũ ('concert', 'sg_ship') cho đơn lịch sử", () => {
    const baseUpdate = {
      customerId: 1,
      items: [{ productId: 1, quantity: 1 }],
    };
    expect(updateOrderSchema.safeParse({ ...baseUpdate, fulfillment: "concert" }).success).toBe(true);
    expect(
      updateOrderSchema.safeParse({
        ...baseUpdate,
        fulfillment: "sg_ship",
        recipientName: "A",
        recipientPhone: "0901234567",
        recipientAddress: "Q1",
      }).success,
    ).toBe(true);
  });
});
