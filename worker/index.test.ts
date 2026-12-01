import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { app, scheduled } from "./index";
import { createSessionToken, SESSION_TTL_MS, verifySessionToken } from "./lib/session";

const mockEnv = {
  ADMIN_PASSWORD: "test-password",
  SESSION_SECRET: "test-session-secret-32-chars-minimum",
  IMAGES: { get: async () => null },
  DB: {},
} as unknown as Env;

describe("worker security headers & session TTL", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("SESSION_TTL_MS bằng 7 ngày và token hết hạn sau 7 ngày", async () => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(SESSION_TTL_MS).toBe(sevenDaysMs);

    const now = 1_764_000_000_000;
    const token = await createSessionToken(mockEnv, now);
    const [expRaw, sig] = token.split(".");
    expect(Number(expRaw)).toBe(now + sevenDaysMs);
    expect(sig.length).toBeGreaterThan(10);

    // Sau 7 ngày thì hết hạn (từ chối trước bước so sánh chữ ký)
    expect(await verifySessionToken(mockEnv, token, now + sevenDaysMs + 1)).toBe(false);
  });

  it("gắn đủ 4 security headers cho cả phản hồi 401, 404, /img/%E0%A4%A và x-actor sai mã hoá không gây 500", async () => {
    for (const path of ["/api/orders", "/api/unknown", "/img/%E0%A4%A"]) {
      const res = await app.request(path, { headers: { "x-actor": "%E0%A4%A" } }, mockEnv);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    }

    const badImg = await app.request("/img/%E0%A4%A", {}, mockEnv);
    expect(badImg.status).toBe(404);
  });

  it("default export cung cấp cả fetch và scheduled handler", async () => {
    expect(typeof worker.fetch).toBe("function");
    expect(typeof worker.scheduled).toBe("function");
    await expect(scheduled({} as ScheduledController, mockEnv, {} as ExecutionContext)).resolves.toBeUndefined();
  });
});
