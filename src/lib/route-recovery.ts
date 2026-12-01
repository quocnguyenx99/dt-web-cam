export const CHUNK_RELOAD_KEY = "pickmerch_chunk_reload_at";
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
export const CLEANUP_TIMEOUT_MS = 1_500;
const MAX_ERROR_MESSAGE_LEN = 160;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ServiceWorkerRegistrationLike {
  unregister(): Promise<boolean>;
}

export interface ServiceWorkerContainerLike {
  getRegistrations(): Promise<readonly ServiceWorkerRegistrationLike[]>;
}

export interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
}

export interface RouteRecoveryDeps {
  storage?: StorageLike | null;
  serviceWorker?: ServiceWorkerContainerLike | null;
  caches?: CacheStorageLike | null;
  reload?: () => void;
  now?: () => number;
  cooldownMs?: number;
  timeoutMs?: number;
}

export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const name = error instanceof Error ? error.name : "";
  return (
    name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /is not a valid JavaScript MIME type/i.test(msg) ||
    /Expected a JavaScript(?:-or-Wasm)? module script/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Loading (?:CSS )?chunk/i.test(msg) ||
    /Unexpected token ['"]?<['"]?/i.test(msg) ||
    /^Load failed$/i.test(msg.trim())
  );
}

function sanitizeSingleLine(raw: string): string | null {
  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !/^at\s+/.test(line));
  if (!firstLine) return null;
  const compact = firstLine.replace(/\s+/g, " ").trim();
  if (!compact) return null;
  if (compact.length <= MAX_ERROR_MESSAGE_LEN) return compact;
  return `${compact.slice(0, MAX_ERROR_MESSAGE_LEN).trimEnd()}…`;
}

export function formatRouteErrorMessage(error: unknown): string | null {
  if (error instanceof Error) {
    return sanitizeSingleLine(error.message) ?? sanitizeSingleLine(error.name);
  }
  if (typeof error === "string") {
    return sanitizeSingleLine(error);
  }
  if (error && typeof error === "object") {
    const rec = error as { status?: unknown; statusText?: unknown; message?: unknown };
    if (typeof rec.status === "number") {
      const statusText = typeof rec.statusText === "string" ? rec.statusText.trim() : "";
      return sanitizeSingleLine(statusText ? `HTTP ${rec.status} ${statusText}` : `HTTP ${rec.status}`);
    }
    if (typeof rec.message === "string") {
      return sanitizeSingleLine(rec.message);
    }
  }
  return null;
}

function getDefaultServiceWorker(): ServiceWorkerContainerLike | null {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker;
}

function getDefaultCaches(): CacheStorageLike | null {
  if (typeof caches === "undefined") return null;
  return caches;
}

export async function clearServiceWorkersAndCaches(
  deps: Pick<RouteRecoveryDeps, "serviceWorker" | "caches" | "timeoutMs"> = {},
): Promise<void> {
  const sw = deps.serviceWorker === undefined ? getDefaultServiceWorker() : deps.serviceWorker;
  const cacheStorage = deps.caches === undefined ? getDefaultCaches() : deps.caches;
  const timeoutMs = deps.timeoutMs ?? CLEANUP_TIMEOUT_MS;

  const tasks: Promise<unknown>[] = [];

  if (sw) {
    tasks.push(
      Promise.resolve()
        .then(() => sw.getRegistrations())
        .then((regs) => Promise.allSettled(regs.map((r) => r.unregister())))
        .catch(() => undefined),
    );
  }

  if (cacheStorage) {
    tasks.push(
      Promise.resolve()
        .then(() => cacheStorage.keys())
        .then((keys) => Promise.allSettled(keys.map((key) => cacheStorage.delete(key))))
        .catch(() => undefined),
    );
  }

  if (tasks.length === 0) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function createRouteRecoveryController(deps: RouteRecoveryDeps = {}) {
  const getStorage = () => {
    if (deps.storage !== undefined) return deps.storage;
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  };
  const getNow = deps.now ?? (() => Date.now());
  const cooldownMs = deps.cooldownMs ?? CHUNK_RELOAD_COOLDOWN_MS;
  const doReload = deps.reload ?? (() => window.location.reload());

  let reloadInFlight = false;

  async function clearAndReload() {
    reloadInFlight = true;
    try {
      await clearServiceWorkersAndCaches({
        serviceWorker: deps.serviceWorker,
        caches: deps.caches,
        timeoutMs: deps.timeoutMs,
      });
    } finally {
      doReload();
    }
  }

  function tryAutoReload(): boolean {
    if (reloadInFlight) return true;

    const storage = getStorage();
    if (!storage) return false;

    const now = getNow();
    try {
      const last = Number(storage.getItem(CHUNK_RELOAD_KEY) ?? 0);
      if (Number.isFinite(last) && last > 0 && now - last < cooldownMs) {
        return false;
      }
      storage.setItem(CHUNK_RELOAD_KEY, String(now));
    } catch {
      return false;
    }

    void clearAndReload();
    return true;
  }

  async function forceReload(): Promise<void> {
    await clearAndReload();
  }

  return {
    tryAutoReload,
    forceReload,
    isReloadInFlight: () => reloadInFlight,
  };
}
