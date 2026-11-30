import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../types";
import { imageRoutes } from "./uploads";

function createImageApp(getMock: ReturnType<typeof vi.fn>) {
  const app = new Hono<AppEnv>();
  app.route("/img", imageRoutes);
  return {
    app,
    env: { IMAGES: { get: getMock } } as never,
  };
}

describe("imageRoutes GET /img/*", () => {
  it("trả 404 khi percent-encoding không hợp lệ (ví dụ %E0%A4%A) và không ném 500", async () => {
    const getMock = vi.fn();
    const { app, env } = createImageApp(getMock);

    const res = await app.request("/img/%E0%A4%A", {}, env);
    expect(res.status).toBe(404);
    expect(getMock).not.toHaveBeenCalled();
  });

  it("trả 404 khi key không khớp UPLOAD_IMAGE_KEY_RE (path traversal, SVG, ngoài thư mục products/)", async () => {
    const getMock = vi.fn();
    const { app, env } = createImageApp(getMock);

    for (const badPath of [
      "/img/secret.png",
      "/img/products/../secret.png",
      "/img/products/sub/photo.png",
      "/img/products/xss.svg",
      "/img/products/payload.html",
    ]) {
      const res = await app.request(badPath, {}, env);
      expect(res.status).toBe(404);
    }
    expect(getMock).not.toHaveBeenCalled();
  });

  it("phục vụ ảnh hợp lệ với X-Content-Type-Options: nosniff và Cache-Control immutable", async () => {
    const bodyBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const getMock = vi.fn().mockResolvedValue({
      body: bodyBytes,
      httpEtag: '"etag-1"',
      writeHttpMetadata(headers: Headers) {
        headers.set("content-type", "image/webp");
      },
    });
    const { app, env } = createImageApp(getMock);

    const res = await app.request("/img/products/550e8400-e29b-41d4-a716-446655440000.webp", {}, env);
    expect(res.status).toBe(200);
    expect(getMock).toHaveBeenCalledWith("products/550e8400-e29b-41d4-a716-446655440000.webp");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("content-type")).toBe("image/webp");
  });
});
