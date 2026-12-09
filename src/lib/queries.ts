import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AccountPurchaseUsage } from "@shared/purchase-rules";
import type {
  CampaignInput,
  CreateOrderInput,
  CustomerInput,
  OrderStateInput,
  ProductInput,
  RestockBatchInput,
  RestockBatchUpdateInput,
  Settings,
  UpdateOrderInput,
} from "@shared/schemas";
import type {
  Campaign,
  CampaignWithCounts,
  Customer,
  CustomerWithOpenOrders,
  OrderDetail,
  OrderSummary,
  Product,
  PurchaseRuleViolation,
  RestockBatch,
  SheetsExportPayload,
  SheetsExportResult,
  SheetsSyncStatus,
  Stats,
  StockReport,
  UpdateOrderResult,
} from "@shared/types";
import { extractPurchaseLimitViolation } from "@/components/purchase-limit-dialog";
import { api, errorMessage } from "./api";

const REFRESH_MS = 15_000;

// ---------- Auth ----------
export function useAuth() {
  return useQuery({
    queryKey: ["auth"],
    queryFn: () => api<{ authenticated: boolean }>("/api/auth/me"),
    staleTime: 60_000,
  });
}

// ---------- Settings ----------
export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/api/settings"), staleTime: 60_000 });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Settings) => api<Settings>("/api/settings", { method: "PUT", json: input }),
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      qc.invalidateQueries({ queryKey: ["public", "shop"] });
    },
  });
}

// ---------- Campaigns ----------
export function useCampaigns() {
  return useQuery({ queryKey: ["campaigns"], queryFn: () => api<CampaignWithCounts[]>("/api/campaigns"), staleTime: 30_000 });
}

export function useSaveCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: CampaignInput }) =>
      id
        ? api<Campaign>(`/api/campaigns/${id}`, { method: "PUT", json: input })
        : api<Campaign>("/api/campaigns", { method: "POST", json: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["campaigns"] });
      qc.invalidateQueries({ queryKey: ["public", "campaigns"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useDeleteCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/api/campaigns/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["campaigns"] });
      qc.invalidateQueries({ queryKey: ["public", "campaigns"] });
    },
  });
}

// ---------- Products ----------
export function useProducts(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["products", campaignId],
    queryFn: () => api<Product[]>(`/api/products?campaignId=${campaignId}`),
    staleTime: 30_000,
    enabled: !!campaignId,
  });
}

export function useSaveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: ProductInput }) =>
      id
        ? api<Product>(`/api/products/${id}`, { method: "PUT", json: input })
        : api<Product>("/api/products", { method: "POST", json: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["public", "products"] });
      qc.invalidateQueries({ queryKey: ["stock"] });
    },
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/api/products/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["public", "products"] });
    },
  });
}

// ---------- Customers ----------
export function useCustomers(q: string) {
  return useQuery({
    queryKey: ["customers", q],
    queryFn: () => api<CustomerWithOpenOrders[]>(`/api/customers?q=${encodeURIComponent(q)}`),
    placeholderData: keepPreviousData,
  });
}

export function useCustomerCheck(name: string) {
  return useQuery({
    queryKey: ["customers", "check", name],
    queryFn: () => api<CustomerWithOpenOrders | null>(`/api/customers/check?name=${encodeURIComponent(name)}`),
    enabled: name.trim().length > 0,
  });
}

export function useCustomer(id: number | undefined) {
  return useQuery({
    queryKey: ["customers", "detail", id],
    queryFn: () => api<{ customer: Customer; orders: OrderSummary[] }>(`/api/customers/${id}`),
    enabled: !!id,
  });
}

export function useSaveCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: CustomerInput }) =>
      id
        ? api<Customer>(`/api/customers/${id}`, { method: "PUT", json: input })
        : api<Customer>("/api/customers", { method: "POST", json: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

export function useDeleteCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/api/customers/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customers"] }),
  });
}

// ---------- Orders ----------
export type OrderTab = "pending" | "preparing" | "ready" | "delivered" | "cancelled" | "all";
export type OrderCounts = Record<"pending" | "preparing" | "ready" | "delivered" | "cancelled" | "unpaid", number>;
export type OrderWhere =
  | "concert"
  | "concert_day3"
  | "concert_day4"
  | "sg"
  | "sg_1012"
  | "sg_1112"
  | "sg_1212"
  | "sg_1312"
  | "sg_nodate";

export function useOrders(params: {
  campaignId?: number;
  tab: OrderTab;
  unpaid?: boolean;
  where?: OrderWhere;
  q?: string;
  customerId?: number;
  from?: string;
  to?: string;
}) {
  const search = new URLSearchParams({ tab: params.tab });
  if (params.campaignId) search.set("campaignId", String(params.campaignId));
  if (params.where) search.set("where", params.where);
  if (params.unpaid) search.set("unpaid", "1");
  if (params.q) search.set("q", params.q);
  if (params.customerId) search.set("customerId", String(params.customerId));
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  return useQuery({
    queryKey: ["orders", "list", params],
    queryFn: () => api<OrderSummary[]>(`/api/orders?${search}`),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });
}

export function useOrderCounts(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["orders", "counts", campaignId],
    queryFn: () => api<OrderCounts>(`/api/orders/counts?campaignId=${campaignId}`),
    refetchInterval: REFRESH_MS,
    enabled: !!campaignId,
  });
}

export function useOrder(id: number | undefined) {
  return useQuery({
    queryKey: ["orders", "detail", id],
    queryFn: () => api<OrderDetail>(`/api/orders/${id}`),
    enabled: !!id,
    refetchInterval: REFRESH_MS,
  });
}

export function useAdminPurchaseUsage(campaignId: number | undefined, customerId: number | undefined, excludeOrderId?: number) {
  const search = new URLSearchParams();
  if (campaignId) search.set("campaignId", String(campaignId));
  if (customerId) search.set("customerId", String(customerId));
  if (excludeOrderId) search.set("excludeOrderId", String(excludeOrderId));
  return useQuery({
    queryKey: ["orders", "usage", campaignId, customerId, excludeOrderId],
    queryFn: () => api<AccountPurchaseUsage>(`/api/orders/usage?${search}`),
    enabled: !!campaignId && !!customerId,
    staleTime: 10_000,
  });
}

function useInvalidateOrders() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["orders"] });
    qc.invalidateQueries({ queryKey: ["customers"] });
    qc.invalidateQueries({ queryKey: ["stats"] });
    qc.invalidateQueries({ queryKey: ["stock"] });
  };
}

export function useCreateOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: (input: CreateOrderInput) => api<OrderDetail>("/api/orders", { method: "POST", json: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: UpdateOrderInput }) =>
      api<UpdateOrderResult>(`/api/orders/${id}`, { method: "PUT", json: input }),
    onSuccess: invalidate,
  });
}

export type StateSnapshot = Pick<OrderSummary, "id" | "status" | "paymentStatus" | "paymentMethod" | "cancelledAt">;

/** Tính thao tác ngược để nút "Hoàn tác" đưa đơn về đúng trạng thái trước đó. */
function reverseOf(order: StateSnapshot, input: OrderStateInput): OrderStateInput {
  const reverse: OrderStateInput = {};
  if (input.cancelled !== undefined && input.cancelled !== (order.cancelledAt !== null)) reverse.cancelled = order.cancelledAt !== null;
  if (input.status && input.status !== order.status) reverse.status = order.status;
  if (input.paymentStatus && input.paymentStatus !== order.paymentStatus) {
    reverse.paymentStatus = order.paymentStatus;
    if (order.paymentStatus === "paid") reverse.paymentMethod = order.paymentMethod;
  } else if (input.paymentMethod !== undefined && input.paymentMethod !== order.paymentMethod) {
    reverse.paymentMethod = order.paymentMethod;
  }
  return reverse;
}

/** Đổi trạng thái đơn + toast có nút Hoàn tác. */
export function useChangeOrderState() {
  const invalidate = useInvalidateOrders();
  const mutation = useMutation({
    mutationFn: ({ id, input }: { id: number; input: OrderStateInput }) =>
      api<OrderDetail>(`/api/orders/${id}/state`, { method: "PATCH", json: input }),
    onSuccess: invalidate,
  });

  const change = async (
    order: StateSnapshot,
    input: OrderStateInput,
    successLabel: string,
    options?: { onLimitViolation?: (violation: PurchaseRuleViolation) => void },
  ): Promise<boolean> => {
    const reverse = reverseOf(order, input);
    try {
      await mutation.mutateAsync({ id: order.id, input });
      toast.success(successLabel, {
        duration: 6000,
        action: Object.keys(reverse).length
          ? {
              label: "Hoàn tác",
              onClick: () =>
                mutation
                  .mutateAsync({ id: order.id, input: reverse })
                  .then(() => toast("Đã hoàn tác"))
                  .catch((e) => toast.error(errorMessage(e))),
            }
          : undefined,
      });
      return true;
    } catch (e) {
      const violation = options?.onLimitViolation ? extractPurchaseLimitViolation(e) : null;
      if (violation && options?.onLimitViolation) {
        options.onLimitViolation(violation);
        return false;
      }
      toast.error(errorMessage(e));
      return false;
    }
  };

  return { change, isPending: mutation.isPending };
}

// ---------- Stats ----------
export type StatsWhere = "all" | "concert_day3" | "concert_day4" | "sg";

export function useStats(params: { campaignId?: number; where?: StatsWhere }) {
  const search = new URLSearchParams();
  if (params.campaignId) search.set("campaignId", String(params.campaignId));
  if (params.where && params.where !== "all") search.set("where", params.where);
  return useQuery({
    queryKey: ["stats", params],
    queryFn: () => api<Stats>(`/api/stats?${search}`),
    placeholderData: keepPreviousData,
  });
}

export function useSheetsSyncStatus(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["export", "sheets-status", campaignId],
    queryFn: () => api<SheetsSyncStatus>(`/api/admin/export/status?campaignId=${campaignId}`),
    enabled: !!campaignId,
    refetchInterval: REFRESH_MS,
  });
}

export function useExportSheets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (campaignId: number) =>
      api<SheetsExportResult>("/api/admin/export/sheets", { method: "POST", json: { campaignId } }),
    onSuccess: (_data, campaignId) => {
      qc.invalidateQueries({ queryKey: ["export", "sheets-status", campaignId] });
    },
  });
}

export function useExportExcel() {
  return useMutation({
    mutationFn: async (campaignId: number) => {
      const payload = await api<SheetsExportPayload>(`/api/admin/export/data?campaignId=${campaignId}`);
      const { downloadCampaignExcel } = await import("./excel-export");
      return downloadCampaignExcel(payload);
    },
  });
}

// ---------- Stock / Kho ----------
export function useStock(campaignId: number | undefined) {
  return useQuery({
    queryKey: ["stock", campaignId],
    queryFn: () => api<StockReport>(`/api/stock?campaignId=${campaignId}`),
    enabled: !!campaignId,
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });
}

function useInvalidateStock() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["stock"] });
}

export function useCreateRestockBatch() {
  const onSuccess = useInvalidateStock();
  return useMutation({
    mutationFn: (input: RestockBatchInput) => api<RestockBatch>("/api/stock/batches", { method: "POST", json: input }),
    onSuccess,
  });
}

export function useUpdateRestockBatch() {
  const onSuccess = useInvalidateStock();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: RestockBatchUpdateInput }) =>
      api<RestockBatch>(`/api/stock/batches/${id}`, { method: "PUT", json: input }),
    onSuccess,
  });
}

export function useDeleteRestockBatch() {
  const onSuccess = useInvalidateStock();
  return useMutation({
    mutationFn: (id: number) => api<{ ok: boolean }>(`/api/stock/batches/${id}`, { method: "DELETE" }),
    onSuccess,
  });
}
