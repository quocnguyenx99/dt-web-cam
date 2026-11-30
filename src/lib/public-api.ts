import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { normalizeName } from "@shared/normalize";
import type { PublicCampaign, PublicOrder, PublicProduct, PublicPurchaseUsage, PublicShopInfo } from "@shared/types";
import { api, ApiError } from "./api";

export function usePublicShop() {
  return useQuery({ queryKey: ["public", "shop"], queryFn: () => api<PublicShopInfo>("/api/public/shop"), staleTime: 60_000 });
}

/** Đợt đang mở (mới nhất trước); không có đợt mở thì là đợt gần nhất. */
export function usePublicCampaigns(options?: { refetchOnFocus?: boolean }) {
  return useQuery({
    queryKey: ["public", "campaigns"],
    queryFn: () => api<PublicCampaign[]>("/api/public/campaigns"),
    staleTime: options?.refetchOnFocus ? 0 : 60_000,
    refetchOnWindowFocus: options?.refetchOnFocus ?? false,
  });
}

export function usePublicProducts(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["public", "products", campaignId],
    queryFn: () => api<PublicProduct[]>(`/api/public/campaigns/${campaignId}/products`),
    enabled: !!campaignId,
    staleTime: 60_000,
  });
}

export function usePublicPurchaseUsage(campaignId: number | undefined, socialName: string) {
  const normalized = normalizeName(socialName);
  return useQuery({
    queryKey: ["public", "usage", campaignId, normalized],
    queryFn: () =>
      api<PublicPurchaseUsage>(`/api/public/campaigns/${campaignId}/usage?name=${encodeURIComponent(socialName.trim())}`),
    enabled: !!campaignId && normalized.length > 0,
    staleTime: 15_000,
    retry: false,
  });
}

export function useBill(code: number, key: string | null) {
  return useQuery({
    queryKey: ["public", "bill", code, key],
    queryFn: () => api<PublicOrder>(`/api/public/orders/${code}?k=${encodeURIComponent(key ?? "")}`),
    enabled: Number.isInteger(code) && code > 0 && Boolean(key),
    refetchInterval: 30_000,
    retry: false,
  });
}

export function billPath(code: number, accessKey: string) {
  return `/don/${code}?k=${accessKey}`;
}

// ---------- Đơn đã đặt trên máy này ----------
export interface SavedOrder {
  code: number;
  accessKey: string;
  createdAt: number;
}

const MY_ORDERS = "my-orders";
export const MAX_HOME_SAVED_ORDERS = 5;

export type SavedOrderCheckStatus = "valid" | "not_found" | "error";

export function getMyOrders(): SavedOrder[] {
  try {
    const list = JSON.parse(localStorage.getItem(MY_ORDERS) ?? "[]");
    return Array.isArray(list) ? list.filter((o) => typeof o?.code === "number" && typeof o?.accessKey === "string") : [];
  } catch {
    return [];
  }
}

export function rememberOrder(order: SavedOrder) {
  try {
    const list = [order, ...getMyOrders().filter((o) => o.code !== order.code)].slice(0, 30);
    localStorage.setItem(MY_ORDERS, JSON.stringify(list));
  } catch {
    // không lưu được thì khách vẫn còn link bill
  }
}

export function classifySavedOrderError(err: unknown): Exclude<SavedOrderCheckStatus, "valid"> {
  return err instanceof ApiError && err.status === 404 ? "not_found" : "error";
}

export function shouldPruneBillOrder(code: number, key: string | null, error: unknown): boolean {
  return Number.isInteger(code) && code > 0 && Boolean(key) && classifySavedOrderError(error) === "not_found";
}

export function reconcileSavedOrders(
  orders: SavedOrder[],
  statuses: ReadonlyMap<number, SavedOrderCheckStatus>,
): { kept: SavedOrder[]; verified: SavedOrder[]; prunedCodes: number[] } {
  const kept: SavedOrder[] = [];
  const verified: SavedOrder[] = [];
  const prunedCodes: number[] = [];

  for (const order of orders) {
    const status = statuses.get(order.code) ?? "error";
    if (status === "not_found") {
      prunedCodes.push(order.code);
      continue;
    }
    kept.push(order);
    if (status === "valid") {
      verified.push(order);
    }
  }

  return { kept, verified, prunedCodes };
}

export function removeMyOrders(codes: Iterable<number>): SavedOrder[] {
  const drop = new Set(codes);
  if (drop.size === 0) return getMyOrders();
  const next = getMyOrders().filter((o) => !drop.has(o.code));
  try {
    localStorage.setItem(MY_ORDERS, JSON.stringify(next));
  } catch {
    // bỏ qua nếu trình duyệt chặn storage
  }
  return next;
}

export function removeMyOrderIfMatching(code: number, accessKey: string): SavedOrder[] {
  const current = getMyOrders();
  const next = current.filter((o) => !(o.code === code && o.accessKey === accessKey));
  if (next.length === current.length) return current;
  try {
    localStorage.setItem(MY_ORDERS, JSON.stringify(next));
  } catch {
    // bỏ qua nếu trình duyệt chặn storage
  }
  return next;
}

export async function verifyAndPruneMyOrders(): Promise<SavedOrder[]> {
  const saved = getMyOrders();
  if (saved.length === 0) return [];

  const entries = await Promise.all(
    saved.map(async (order): Promise<[number, SavedOrderCheckStatus]> => {
      try {
        await api<PublicOrder>(`/api/public/orders/${order.code}?k=${encodeURIComponent(order.accessKey)}`);
        return [order.code, "valid"];
      } catch (err) {
        return [order.code, classifySavedOrderError(err)];
      }
    }),
  );

  const statuses = new Map<number, SavedOrderCheckStatus>(entries);
  const { verified, prunedCodes } = reconcileSavedOrders(saved, statuses);
  if (prunedCodes.length > 0) {
    removeMyOrders(prunedCodes);
  }
  return verified.slice(0, MAX_HOME_SAVED_ORDERS);
}

export function useVerifiedMyOrders() {
  const [initialSaved] = useState(getMyOrders);
  const signature = initialSaved.map((o) => `${o.code}:${o.accessKey}`).join(",");
  return useQuery({
    queryKey: ["public", "my-orders", signature],
    queryFn: verifyAndPruneMyOrders,
    enabled: initialSaved.length > 0,
    staleTime: 0,
    retry: false,
  });
}
