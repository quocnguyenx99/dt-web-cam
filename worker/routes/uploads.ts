import { Hono } from "hono";
import { UPLOAD_IMAGE_KEY_RE } from "../../shared/schemas";
import { detectImageType } from "../lib/image-magic";
import type { AppEnv } from "../types";

const MAX_BYTES = 5 * 1024 * 1024;

export const uploadRoutes = new Hono<AppEnv>().post("/", async (c) => {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "Thiếu file ảnh" }, 400);
  if (file.size === 0) return c.json({ error: "File ảnh rỗng" }, 400);
  if (file.size > MAX_BYTES) return c.json({ error: "Ảnh quá lớn (tối đa 5MB)" }, 400);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageType(bytes);
  if (!detected) return c.json({ error: "Chỉ hỗ trợ ảnh JPEG, PNG, WebP, GIF hợp lệ" }, 400);

  const key = `products/${crypto.randomUUID()}.${detected.ext}`;
  await c.env.IMAGES.put(key, bytes, { httpMetadata: { contentType: detected.contentType } });
  return c.json({ key }, 201);
});

/** Ảnh công khai (khách cũng xem). Key là UUID nên cache vĩnh viễn được. */
export const imageRoutes = new Hono<AppEnv>().get("/*", async (c) => {
  let key: string;
  try {
    key = decodeURIComponent(c.req.path.replace(/^\/img\//, ""));
  } catch {
    return c.notFound();
  }
  if (!UPLOAD_IMAGE_KEY_RE.test(key)) return c.notFound();
  const obj = await c.env.IMAGES.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");
  return new Response(obj.body, { headers });
});
