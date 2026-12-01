import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { createDb } from "./lib/db";
import { BusinessError } from "./lib/order-logic";
import { COOKIE_NAME, verifySessionToken } from "./lib/session";
import { syncOpenCampaignsToSheets } from "./lib/sheets-sync";
import { authRoutes } from "./routes/auth";
import { campaignRoutes } from "./routes/campaigns";
import { customerRoutes } from "./routes/customers";
import { exportRoutes } from "./routes/export";
import { orderRoutes } from "./routes/orders";
import { productRoutes } from "./routes/products";
import { publicRoutes } from "./routes/public";
import { settingsRoutes, statsRoutes } from "./routes/stats";
import { stockRoutes } from "./routes/stock";
import { imageRoutes, uploadRoutes } from "./routes/uploads";
import type { AppEnv } from "./types";

export const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  c.res.headers.set("X-Frame-Options", "DENY");
  c.res.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
});

app.use("*", async (c, next) => {
  c.set("db", createDb(c.env.DB));
  const rawActor = c.req.header("x-actor");
  let actor: string | null = null;
  if (rawActor) {
    try {
      actor = decodeURIComponent(rawActor).trim().slice(0, 40) || null;
    } catch {
      actor = null;
    }
  }
  c.set("actor", actor);
  await next();
});

app.route("/img", imageRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/public", publicRoutes);

// Mọi API còn lại cần đăng nhập
app.use("/api/*", async (c, next) => {
  if (!(await verifySessionToken(c.env, getCookie(c, COOKIE_NAME)))) {
    return c.json({ error: "Phiên đăng nhập đã hết, vui lòng đăng nhập lại" }, 401);
  }
  await next();
});

app.route("/api/campaigns", campaignRoutes);
app.route("/api/products", productRoutes);
app.route("/api/stock", stockRoutes);
app.route("/api/uploads", uploadRoutes);
app.route("/api/customers", customerRoutes);
app.route("/api/orders", orderRoutes);
app.route("/api/stats", statsRoutes);
app.route("/api/settings", settingsRoutes);
app.route("/api/admin/export", exportRoutes);

app.notFound((c) => c.json({ error: "Không tìm thấy" }, 404));

app.onError((err, c) => {
  if (err instanceof BusinessError) return c.json({ error: err.message }, err.status);
  if (err instanceof HTTPException) {
    if (err.status === 400) return c.json({ error: "Dữ liệu không hợp lệ" }, 400);
    return err.getResponse();
  }
  console.error(err);
  return c.json({ error: "Có lỗi xảy ra, vui lòng thử lại" }, 500);
});

export async function scheduled(_controller: ScheduledController, env: AppEnv["Bindings"], _ctx: ExecutionContext) {
  const outcomes = await syncOpenCampaignsToSheets(createDb(env.DB), env);
  const changed = outcomes.filter((o) => o.status !== "skipped");
  if (changed.length > 0) {
    console.log("[sheets-sync] cron outcomes:", JSON.stringify(changed));
  }
}

export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<AppEnv["Bindings"]>;
