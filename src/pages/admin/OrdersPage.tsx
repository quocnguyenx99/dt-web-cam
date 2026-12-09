import { ClipboardListIcon, PackageCheckIcon, SearchIcon } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { OrderSummary } from "@shared/types";
import { OrderQuickActions } from "@/components/order-actions";
import { FulfillmentBadge, PaymentBadge, StatusBadge } from "@/components/order-bits";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatAgo, formatVnd } from "@/lib/format";
import { type OrderTab, type OrderWhere, useOrderCounts, useOrders, useStock } from "@/lib/queries";
import { cn } from "@/lib/utils";

const TABS: { value: OrderTab; label: string }[] = [
  { value: "pending", label: "Chờ xác nhận" },
  { value: "preparing", label: "Đã tiếp nhận" },
  { value: "ready", label: "Đủ hàng" },
  { value: "delivered", label: "Đã giao" },
  { value: "cancelled", label: "Đã huỷ" },
];

const WHERE: { value: OrderWhere | null; label: string }[] = [
  { value: null, label: "Tất cả" },
  { value: "sg_1012", label: "SG 10/12" },
  { value: "sg_1112", label: "SG 11/12" },
  { value: "sg_1212", label: "SG 12/12" },
  { value: "sg_1312", label: "SG 13/12" },
  { value: "sg_nodate", label: "SG chưa chọn ngày" },
  { value: "concert_day3", label: "Concert DAY 3" },
  { value: "concert_day4", label: "Concert DAY 4" },
];

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const { campaign } = useCurrentCampaign();
  const counts = useOrderCounts(campaign?.id).data;
  const defaultTab: OrderTab = counts?.pending ? "pending" : "preparing";
  const tab = (params.get("tab") as OrderTab) || defaultTab;
  const unpaid = params.get("unpaid") === "1";
  const packableOnly = params.get("packable") === "1";
  const where = (params.get("where") as OrderWhere | null) ?? undefined;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const orders = useOrders({
    campaignId: campaign?.id,
    tab: q ? "all" : tab,
    unpaid,
    where,
    q,
    from: from || undefined,
    to: to || undefined,
  });
  const stock = useStock(tab === "preparing" ? campaign?.id : undefined);
  const packable = useMemo(() => new Set(stock.data?.packableOrderIds ?? []), [stock.data]);

  function update(next: Record<string, string | null>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  }

  const list = (orders.data ?? []).filter((o) => !packableOnly || tab !== "preparing" || packable.has(o.id));

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên khách hoặc số đơn" className="pl-10 font-medium" aria-label="Tìm đơn" />
      </div>

      {!q && (
        <Tabs value={tab} onValueChange={(v) => update({ tab: v, packable: null })}>
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1.5 overflow-visible rounded-none bg-transparent p-0">
            {TABS.map((t) => {
              const n = counts?.[t.value as keyof typeof counts] ?? 0;
              const isActive = tab === t.value;
              return (
                <TabsTrigger
                  key={t.value}
                  value={t.value}
                  className="h-auto flex-none rounded-full border-2 border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground data-[state=active]:border-primary data-[state=active]:bg-pink data-[state=active]:text-foreground data-[state=active]:shadow-none"
                >
                  {t.label}
                  {t.value !== "delivered" && t.value !== "cancelled" && n > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[11px] leading-none font-bold tabular-nums",
                        t.value === "pending" || isActive ? "bg-primary text-primary-foreground" : "bg-pink text-foreground",
                      )}
                    >
                      {n}
                    </span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {WHERE.map((w) => (
          <button
            key={w.label}
            type="button"
            aria-pressed={where === (w.value ?? undefined)}
            onClick={() => update({ where: w.value })}
            className={cn(
              "rounded-full border-2 px-3 py-1 text-xs font-bold",
              where === (w.value ?? undefined) ? "border-plum bg-plum text-white" : "border-border bg-card text-foreground",
            )}
          >
            {w.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm font-semibold text-foreground">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={unpaid} onChange={(e) => update({ unpaid: e.target.checked ? "1" : null })} />
          Chưa thu {counts ? `(${counts.unpaid})` : ""}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-foreground">
        <span>Ngày đặt từ</span>
        <input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => update({ from: e.target.value || null })}
          className="rounded-lg border-2 border-border bg-card px-2 py-1 font-semibold"
          aria-label="Ngày đặt từ"
        />
        <span>đến</span>
        <input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => update({ to: e.target.value || null })}
          className="rounded-lg border-2 border-border bg-card px-2 py-1 font-semibold"
          aria-label="Ngày đặt đến"
        />
        {(from || to) && (
          <button type="button" onClick={() => update({ from: null, to: null })} className="text-primary underline">
            Xoá lọc ngày
          </button>
        )}
        {!orders.isPending && <span className="ml-auto text-muted-foreground">{list.length} đơn</span>}
      </div>

      {tab === "preparing" && !q && (
        <label className="flex w-fit items-center gap-2 rounded-full border border-success/40 bg-mint px-3 py-1.5 text-xs font-bold text-success">
          <input type="checkbox" className="size-4 accent-[var(--success)]" checked={packableOnly} onChange={(e) => update({ packable: e.target.checked ? "1" : null })} />
          Chỉ đơn đã đủ hàng để soạn ({packable.size})
        </label>
      )}

      {orders.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : list.length ? (
        <div className={cn("flex flex-col gap-3 transition-opacity", orders.isPlaceholderData && "opacity-60")}>
          {list.map((o) => (
            <OrderCard key={o.id} order={o} packable={tab === "preparing" && packable.has(o.id)} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
          <ClipboardListIcon className="size-10 opacity-40" />
          <p className="font-medium">{q ? "Không tìm thấy đơn phù hợp" : tab === "pending" ? "Không có đơn nào chờ xác nhận" : "Chưa có đơn nào ở mục này"}</p>
          {!q && tab === "preparing" && (
            <Link to="/admin/orders/new" className="text-sm font-bold text-primary">
              Tạo đơn mới
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function OrderCard({ order, packable }: { order: OrderSummary; packable: boolean }) {
  return (
    <Card className={cn("flex flex-col gap-3 p-4", order.cancelledAt && "opacity-75", order.status === "pending" && !order.cancelledAt && "border-2 border-butter")}>
      <Link to={`/admin/orders/${order.id}`} className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="font-display text-xl font-extrabold text-primary">#{order.code}</span>
            <span className="break-words text-base font-bold text-foreground">{order.socialName}</span>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-display text-lg font-extrabold text-foreground tabular-nums">{formatVnd(order.total)}</p>
            <p className="text-xs font-semibold text-muted-foreground">{order.itemCount} món</p>
          </div>
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          {order.source === "customer" ? "Khách tự đặt " : "Tạo "}
          {formatAgo(order.createdAt)}
          {" · "}
          {new Date(order.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
        </p>
        {order.itemsPreview && order.itemsPreview.length > 0 && (
          <ul className="flex flex-col gap-1.5 rounded-xl bg-muted/50 px-3 py-2 text-sm font-semibold text-foreground">
            {order.itemsPreview.map((it, idx) => (
              <li key={idx} className="flex items-start justify-between gap-3">
                <span className="min-w-0 break-words">{it.name}</span>
                <span className="shrink-0 rounded-lg bg-primary px-2 py-0.5 font-display text-lg font-extrabold leading-tight tabular-nums text-primary-foreground">×{it.quantity}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge order={order} />
          <PaymentBadge order={order} />
          <FulfillmentBadge fulfillment={order.fulfillment} />
          {packable && (
            <Badge variant="ready">
              <PackageCheckIcon /> Có đủ hàng
            </Badge>
          )}
        </div>
        {order.customerNote && <p className="break-words whitespace-pre-line rounded-xl bg-butter/70 px-3 py-1.5 text-xs font-medium text-foreground">Khách ghi: {order.customerNote}</p>}
        {order.noteInternal && <p className="break-words whitespace-pre-line rounded-xl bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">Ghi chú: {order.noteInternal}</p>}
      </Link>
      <OrderQuickActions order={order} />
    </Card>
  );
}
