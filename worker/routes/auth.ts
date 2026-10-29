import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { loginSchema } from "../../shared/schemas";
import { COOKIE_NAME, createSessionToken, passwordMatches, SESSION_TTL_MS, verifySessionToken } from "../lib/session";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

export const authRoutes = new Hono<AppEnv>()
  .post("/login", validate("json", loginSchema), async (c) => {
    const ip = c.req.header("cf-connecting-ip") ?? "local";
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: ip });
    if (!success) return c.json({ error: "Thử quá nhiều lần, vui lòng đợi 1 phút" }, 429);

    if (!(await passwordMatches(c.req.valid("json").password, c.env.ADMIN_PASSWORD))) {
      return c.json({ error: "Sai mật khẩu" }, 401);
    }
    setCookie(c, COOKIE_NAME, await createSessionToken(c.env), {
      httpOnly: true,
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
    return c.json({ ok: true });
  })
  .post("/logout", (c) => {
    deleteCookie(c, COOKIE_NAME, { path: "/" });
    return c.json({ ok: true });
  })
  .get("/me", async (c) => {
    return c.json({ authenticated: await verifySessionToken(c.env, getCookie(c, COOKIE_NAME)) });
  });
