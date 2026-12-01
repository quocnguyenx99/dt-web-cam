import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { loginSchema } from "../../shared/schemas";
import {
  checkLoginLockout,
  getClientIp,
  LOGIN_LOCKED_MESSAGE,
  recordLoginFailure,
  resetLoginFailures,
} from "../lib/rate-limit";
import { COOKIE_NAME, createSessionToken, passwordMatches, SESSION_TTL_MS, verifySessionToken } from "../lib/session";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

export const authRoutes = new Hono<AppEnv>()
  .post("/login", validate("json", loginSchema), async (c) => {
    const db = c.var.db;
    const ip = getClientIp(c);

    const { locked } = await checkLoginLockout(db, ip);
    if (locked) return c.json({ error: LOGIN_LOCKED_MESSAGE }, 429);

    if (c.env.LOGIN_LIMITER) {
      const { success } = await c.env.LOGIN_LIMITER.limit({ key: ip });
      if (!success) return c.json({ error: LOGIN_LOCKED_MESSAGE }, 429);
    }

    if (!(await passwordMatches(c.req.valid("json").password, c.env.ADMIN_PASSWORD))) {
      await recordLoginFailure(db, ip);
      return c.json({ error: "Sai mật khẩu" }, 401);
    }

    await resetLoginFailures(db, ip);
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
