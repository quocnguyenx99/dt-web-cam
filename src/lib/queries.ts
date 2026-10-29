import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  CreateOrderInput,
  CustomerInput,
  OrderStateInput,
  ProductInput,
  Settings,
  UpdateOrderInput,
} from "@shared/schemas";
import type {
  Customer,
  CustomerWithOpenOrders,
  OrderDetail,
  OrderSummary,
  Product,
  Stats,
  UpdateOrderResult,
} from "@shared/types";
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
    onSuccess: (data) => qc.setQueryData(["settings"], data),
  });
}

// ---------- Products ----------
export function useProducts() {
  return useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/api/products"), staleTime: 30_000 });
}

export function useSaveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: ProductInput }) =>
      id
        ? api<Product>(`/api/products/${id}`, { method: "PUT", json: input })
        : api<Product>("/api/products", { method: "POST", json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/api/products/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["products"] }),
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
export type OrderTab = "preparing" | "ready" | "delivered" | "cancelled" | "all";
export type OrderCounts = Record<"preparing" | "ready" | "delivered" | "cancelled" | "unpaid", number>;

export function useOrders(params: { tab: OrderTab; unpaid?: boolean; q?: string; customerId?: number }) {
  const search = new URLSearchParams({ tab: params.tab });
  if (params.unpaid) search.set("unpaid", "1");
  if (params.q) search.set("q", params.q);
  if (params.customerId) search.set("customerId", String(params.customerId));
  return useQuery({
    queryKey: ["orders", "list", params],
    queryFn: () => api<OrderSummary[]>(`/api/orders?${search}`),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });
}

export function useOrderCounts() {
  return useQuery({
    queryKey: ["orders", "counts"],
    queryFn: () => api<OrderCounts>("/api/orders/counts"),
    refetchInterval: REFRESH_MS,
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

function useInvalidateOrders() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["orders"] });
    qc.invalidateQueries({ queryKey: ["customers"] });
    qc.invalidateQueries({ queryKey: ["stats"] });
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

export function useSplitOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, itemIds }: { id: number; itemIds: number[] }) =>
      api<{ original: OrderDetail; created: OrderDetail }>(`/api/orders/${id}/split`, { method: "POST", json: { itemIds } }),
    onSuccess: invalidate,
  });
}

type StateSnapshot = Pick<OrderSummary, "id" | "status" | "paymentStatus" | "paymentMethod" | "cancelledAt">;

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

  const change = async (order: StateSnapshot, input: OrderStateInput, successLabel: string) => {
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
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return { change, isPending: mutation.isPending };
}

// ---------- Stats ----------
export function useStats(range: { from?: number; to?: number }) {
  const search = new URLSearchParams();
  if (range.from) search.set("from", String(range.from));
  if (range.to) search.set("to", String(range.to));
  return useQuery({
    queryKey: ["stats", range],
    queryFn: () => api<Stats>(`/api/stats?${search}`),
    placeholderData: keepPreviousData,
  });
}
