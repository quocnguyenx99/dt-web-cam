import { Hono } from "hono";
import type { AppEnv } from "../types";

const MAX_BYTES = 5 * 1024 * 1024;
const EXT: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };

export const uploadRoutes = new Hono<AppEnv>().post("/", async (c) => {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "Thiếu file ảnh" }, 400);
  const ext = EXT[file.type];
  if (!ext) return c.json({ error: "Chỉ hỗ trợ ảnh WebP, JPEG, PNG" }, 400);
  if (file.size > MAX_BYTES) return c.json({ error: "Ảnh quá lớn (tối đa 5MB)" }, 400);

  const key = `products/${crypto.randomUUID()}.${ext}`;
  await c.env.IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return c.json({ key }, 201);
});

/** Ảnh công khai (khách cũng xem). Key là UUID nên cache vĩnh viễn được. */
export const imageRoutes = new Hono<AppEnv>().get("/*", async (c) => {
  const key = decodeURIComponent(c.req.path.replace(/^\/img\//, ""));
  const obj = await c.env.IMAGES.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
});
