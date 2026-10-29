import { getActor } from "./actor";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data: unknown,
  ) {
    super(message);
  }
}

/** Gọi khi API báo hết phiên (401) – AdminLayout gắn hàm điều hướng về trang đăng nhập. */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const actor = getActor();
  const res = await fetch(path, {
    ...rest,
    credentials: "same-origin",
    headers: {
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
      ...(actor ? { "x-actor": encodeURIComponent(actor) } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/api/auth")) onUnauthorized?.();
    const message = (data as { error?: string } | null)?.error ?? "Có lỗi xảy ra, vui lòng thử lại";
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Có lỗi xảy ra, vui lòng thử lại";
}

export function imageUrl(key: string | null | undefined): string | null {
  return key ? `/img/${key}` : null;
}
