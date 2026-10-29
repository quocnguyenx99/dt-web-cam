import { ClipboardListIcon, SearchIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { OrderSummary } from "@shared/types";
import { OrderQuickActions } from "@/components/order-actions";
import { PaymentBadge, StatusBadge } from "@/components/order-bits";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatAgo, formatVnd } from "@/lib/format";
import { type OrderTab, useOrderCounts, useOrders } from "@/lib/queries";
import { cn } from "@/lib/utils";

const TABS: { value: OrderTab; label: string }[] = [
  { value: "preparing", label: "Đang soạn" },
  { value: "ready", label: "Sẵn sàng" },
  { value: "delivered", label: "Đã giao" },
  { value: "cancelled", label: "Đã huỷ" },
];

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as OrderTab) || "preparing";
  const unpaid = params.get("unpaid") === "1";
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const counts = useOrderCounts().data;
  const orders = useOrders({ tab: q ? "all" : tab, unpaid, q });

  function update(next: Record<string, string | null>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo tên khách hoặc mã đơn" className="pl-9" />
      </div>

      {!q && (
        <Tabs value={tab} onValueChange={(v) => update({ tab: v })}>
          <TabsList>
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
                {counts && t.value !== "delivered" && counts[t.value as keyof typeof counts] > 0 && (
                  <span className="rounded-full bg-primary/15 px-1.5 text-xs text-primary">{counts[t.value as keyof typeof counts]}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      <label className="flex w-fit items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={unpaid} onChange={(e) => update({ unpaid: e.target.checked ? "1" : null })} />
        Chỉ đơn chưa thu tiền {counts ? `(${counts.unpaid})` : ""}
      </label>

      {orders.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : orders.data?.length ? (
        <div className={cn("flex flex-col gap-3 transition-opacity", orders.isPlaceholderData && "opacity-60")}>
          {orders.data.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
          <ClipboardListIcon className="size-10 opacity-40" />
          <p>{q ? "Không tìm thấy đơn phù hợp" : "Chưa có đơn nào ở mục này"}</p>
          {!q && tab === "preparing" && (
            <Link to="/admin/orders/new" className="text-sm font-medium text-primary">
              + Tạo đơn mới
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function OrderCard({ order }: { order: OrderSummary }) {
  return (
    <Card className={cn("flex flex-col gap-3 p-4", order.cancelledAt && "opacity-70")}>
      <Link to={`/admin/orders/${order.id}`} className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold">{order.socialName}</p>
            <p className="text-xs text-muted-foreground">
              #{order.code} · {formatAgo(order.createdAt)}
            </p>
          </div>
          <div className="text-right">
            <p className="font-semibold text-primary">{formatVnd(order.total)}</p>
            <p className="text-xs text-muted-foreground">{order.itemCount} món</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge order={order} />
          <PaymentBadge order={order} />
        </div>
        {order.noteInternal && <p className="line-clamp-2 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">📝 {order.noteInternal}</p>}
      </Link>
      <OrderQuickActions order={order} />
    </Card>
  );
}
