import { useQuery } from "@tanstack/react-query";
import type { PublicCampaign, PublicOrder, PublicProduct, PublicShopInfo } from "@shared/types";
import { api } from "./api";

export function usePublicShop() {
  return useQuery({ queryKey: ["public", "shop"], queryFn: () => api<PublicShopInfo>("/api/public/shop"), staleTime: 300_000 });
}

/** Đợt đang mở (mới nhất trước); không có đợt mở thì là đợt gần nhất. */
export function usePublicCampaigns() {
  return useQuery({ queryKey: ["public", "campaigns"], queryFn: () => api<PublicCampaign[]>("/api/public/campaigns"), staleTime: 60_000 });
}

export function usePublicProducts(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["public", "products", campaignId],
    queryFn: () => api<PublicProduct[]>(`/api/public/campaigns/${campaignId}/products`),
    enabled: !!campaignId,
    staleTime: 60_000,
  });
}

export function useBill(code: number, key: string | null) {
  return useQuery({
    queryKey: ["public", "bill", code, key],
    queryFn: () => api<PublicOrder>(`/api/public/orders/${code}?k=${encodeURIComponent(key ?? "")}`),
    enabled: !!code && !!key,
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
