import { describe, expect, it, vi } from "vitest";
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_KEY,
  clearServiceWorkersAndCaches,
  createRouteRecoveryController,
  formatRouteErrorMessage,
  isChunkLoadError,
} from "./route-recovery";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("isChunkLoadError", () => {
  it("recognizes chunk and module load errors across Chrome, Firefox, and Safari/WebKit", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/OrderPage-abc.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module: https://example.com/assets/OrderPage-abc.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
    expect(isChunkLoadError(new TypeError("Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of text/html"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Load failed"))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/index.css"))).toBe(true);
    expect(isChunkLoadError(new SyntaxError("Unexpected token '<'"))).toBe(true);

    const webpackChunkErr = new Error("Loading chunk 42 failed");
    webpackChunkErr.name = "ChunkLoadError";
    expect(isChunkLoadError(webpackChunkErr)).toBe(true);
  });

  it("does not misclassify ordinary runtime errors", () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'default')"))).toBe(false);
    expect(isChunkLoadError(new ReferenceError("foo is not defined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe("formatRouteErrorMessage", () => {
  it("returns the first line of Error.message without stack trace", () => {
    const err = new TypeError("Importing a module script failed.\n    at loadChunk (index.js:1:2)");
    err.stack = "TypeError: Importing a module script failed.\n    at foo (index.js:1:2)";
    expect(formatRouteErrorMessage(err)).toBe("Importing a module script failed.");
  });

  it("falls back to Error.name when message is empty", () => {
    expect(formatRouteErrorMessage(new RangeError(""))).toBe("RangeError");
  });

  it("formats React Router error responses cleanly", () => {
    expect(formatRouteErrorMessage({ status: 404, statusText: "Not Found", data: null })).toBe("HTTP 404 Not Found");
    expect(formatRouteErrorMessage({ status: 500, statusText: "" })).toBe("HTTP 500");
  });

  it("truncates overly long messages and handles empty inputs", () => {
    const longMsg = "x".repeat(300);
    const formatted = formatRouteErrorMessage(new Error(longMsg));
    expect(formatted).not.toBeNull();
    expect(formatted!.length).toBeLessThanOrEqual(161);
    expect(formatted!.endsWith("…")).toBe(true);

    expect(formatRouteErrorMessage(null)).toBeNull();
    expect(formatRouteErrorMessage(undefined)).toBeNull();
    expect(formatRouteErrorMessage("   ")).toBeNull();
  });
});

describe("clearServiceWorkersAndCaches", () => {
  it("unregisters all service workers and deletes all cache storage keys", async () => {
    const unregister1 = vi.fn().mockResolvedValue(true);
    const unregister2 = vi.fn().mockResolvedValue(true);
    const deleteCache = vi.fn().mockResolvedValue(true);

    await clearServiceWorkersAndCaches({
      serviceWorker: {
        getRegistrations: vi.fn().mockResolvedValue([{ unregister: unregister1 }, { unregister: unregister2 }]),
      },
      caches: {
        keys: vi.fn().mockResolvedValue(["workbox-precache-v2-old", "runtime-cache"]),
        delete: deleteCache,
      },
    });

    expect(unregister1).toHaveBeenCalledTimes(1);
    expect(unregister2).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("workbox-precache-v2-old");
    expect(deleteCache).toHaveBeenCalledWith("runtime-cache");
  });

  it("swallows errors from SW or Cache API without throwing", async () => {
    await expect(
      clearServiceWorkersAndCaches({
        serviceWorker: {
          getRegistrations: vi.fn().mockRejectedValue(new Error("SW blocked")),
        },
        caches: {
          keys: vi.fn().mockRejectedValue(new Error("Caches blocked")),
          delete: vi.fn(),
        },
      }),
    ).resolves.toBeUndefined();
  });

  it("does not hang when SW or Cache API never settles", async () => {
    const never = new Promise<never>(() => {});
    const start = Date.now();
    await clearServiceWorkersAndCaches({
      serviceWorker: { getRegistrations: () => never },
      caches: { keys: () => never, delete: vi.fn() },
      timeoutMs: 30,
    });
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe("createRouteRecoveryController", () => {
  it("auto-reloads once after clearing SW and caches, then enforces cooldown", async () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();
    const unregister = vi.fn().mockResolvedValue(true);
    const deleteCache = vi.fn().mockResolvedValue(true);
    let now = 100_000;

    const controller = createRouteRecoveryController({
      storage,
      reload,
      now: () => now,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
      caches: { keys: vi.fn().mockResolvedValue(["workbox-precache-v2"]), delete: deleteCache },
    });

    // First failure triggers recovery
    expect(controller.tryAutoReload()).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBe("100000");

    // Concurrent call (e.g. RouteErrorFallback useEffect right after vite:preloadError) stays in-flight without duplicating reload
    expect(controller.tryAutoReload()).toBe(true);

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("workbox-precache-v2");

    // Fresh page load within cooldown window must NOT auto-reload again (prevents loop)
    now += 2_000;
    const afterReloadController = createRouteRecoveryController({
      storage,
      reload,
      now: () => now,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([]) },
      caches: { keys: vi.fn().mockResolvedValue([]), delete: vi.fn() },
    });
    expect(afterReloadController.tryAutoReload()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // After cooldown expires, auto-reload is allowed again
    now += CHUNK_RELOAD_COOLDOWN_MS + 1;
    expect(afterReloadController.tryAutoReload()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it("refuses auto-reload when sessionStorage throws to prevent reload loops", () => {
    const reload = vi.fn();
    const controller = createRouteRecoveryController({
      storage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("SecurityError");
        },
      },
      reload,
    });

    expect(controller.tryAutoReload()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("forceReload clears SW and caches and reloads even inside cooldown or broken storage", async () => {
    const reload = vi.fn();
    const unregister = vi.fn().mockResolvedValue(true);
    const deleteCache = vi.fn().mockResolvedValue(true);

    const controller = createRouteRecoveryController({
      storage: {
        getItem: () => String(Date.now()),
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
      reload,
      serviceWorker: { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) },
      caches: { keys: vi.fn().mockResolvedValue(["workbox-precache-v2"]), delete: deleteCache },
    });

    await controller.forceReload();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("workbox-precache-v2");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
