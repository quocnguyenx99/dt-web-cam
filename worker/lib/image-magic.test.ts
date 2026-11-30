import { describe, expect, it } from "vitest";
import { pickupPhotoInputSchema, productInputSchema } from "../../shared/schemas";
import { detectImageType } from "./image-magic";

describe("detectImageType", () => {
  it("detects valid JPEG, PNG, WebP, and GIF magic bytes", () => {
    expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toEqual({
      ext: "jpg",
      contentType: "image/jpeg",
    });
    expect(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toEqual({
      ext: "png",
      contentType: "image/png",
    });
    // RIFF....WEBP
    expect(
      detectImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])),
    ).toEqual({
      ext: "webp",
      contentType: "image/webp",
    });
    // GIF89a & GIF87a
    expect(detectImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toEqual({
      ext: "gif",
      contentType: "image/gif",
    });
    expect(detectImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]))).toEqual({
      ext: "gif",
      contentType: "image/gif",
    });
  });

  it("rejects spoofed HTML/SVG, RIFF non-WebP, empty, or truncated inputs", () => {
    expect(detectImageType(new Uint8Array([]))).toBeNull();
    expect(detectImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("<html><body>hi</body></html>"))).toBeNull();
    // RIFF....WAVE (not WEBP)
    expect(
      detectImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45])),
    ).toBeNull();
  });
});

describe("pickupPhotoInputSchema imageKey prefix validation", () => {
  it("accepts uploaded keys with the products/ prefix", () => {
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "products/550e8400-e29b-41d4-a716-446655440000.webp" }).success).toBe(true);
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "products/abc_123.png", caption: "Cổng A" }).success).toBe(true);
  });

  it("rejects keys outside products/ prefix or containing traversal/slashes", () => {
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "other/photo.png" }).success).toBe(false);
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "products/../secret.png" }).success).toBe(false);
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "products/sub/photo.png" }).success).toBe(false);
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "https://evil.com/x.png" }).success).toBe(false);
    expect(pickupPhotoInputSchema.safeParse({ imageKey: "products/file.svg" }).success).toBe(false);
  });
});

describe("productInputSchema imageKey prefix validation", () => {
  const baseProduct = { campaignId: 1, name: "Áo thun", price: 350000 };

  it("chấp nhận null, chuỗi rỗng và key đúng chuẩn products/", () => {
    expect(productInputSchema.parse({ ...baseProduct, imageKey: null }).imageKey).toBeNull();
    expect(productInputSchema.parse({ ...baseProduct, imageKey: "  " }).imageKey).toBeNull();
    expect(
      productInputSchema.parse({ ...baseProduct, imageKey: "products/550e8400-e29b-41d4-a716-446655440000.webp" }).imageKey,
    ).toBe("products/550e8400-e29b-41d4-a716-446655440000.webp");
  });

  it("từ chối key ngoài thư mục products/ hoặc path traversal / SVG", () => {
    expect(productInputSchema.safeParse({ ...baseProduct, imageKey: "other/photo.png" }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...baseProduct, imageKey: "products/../secret.png" }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...baseProduct, imageKey: "https://evil.com/x.png" }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...baseProduct, imageKey: "products/icon.svg" }).success).toBe(false);
  });
});
