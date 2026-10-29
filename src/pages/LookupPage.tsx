import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2Icon, Loader2Icon, MessageCircleIcon, SearchIcon, XCircleIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { METHOD_LABEL } from "@shared/constants";
import type { PublicLookupResult, PublicOrder, PublicShopInfo } from "@shared/types";
import { ProductImage, StatusStepper } from "@/components/order-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import { formatTime, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function LookupPage() {
  const [params, setParams] = useSearchParams();
  const [name, setName] = useState(params.get("name") ?? "");
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => api<PublicShopInfo>("/api/public/shop"), staleTime: 300_000 });
  const lookup = useMutation({
    mutationFn: (value: string) => api<PublicLookupResult>("/api/public/lookup", { method: "POST", json: { name: value } }),
  });

  // Mở từ link trong tin nhắn (?name=...) thì tự tra cứu luôn
  useEffect(() => {
    const initial = params.get("name");
    if (initial) lookup.mutate(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setParams({ name: name.trim() }, { replace: true });
    lookup.mutate(name.trim());
  }

  const shopName = shop.data?.shopName ?? "";
  useEffect(() => {
    if (shopName) document.title = `Tra cứu đơn · ${shopName}`;
  }, [shopName]);

  const result = lookup.data;
  const readyCount = result?.orders.filter((o) => !o.cancelled && o.status === "ready").length ?? 0;

  return (
    <div className="min-h-dvh bg-gradient-to-b from-accent/70 to-background">
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-10 pb-16">
        <header className="text-center">
          <img src="/icon.svg" alt="" className="mx-auto mb-3 size-14 rounded-2xl shadow-sm" />
          <h1 className="text-2xl font-bold">{shopName || " "}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Nhập đúng tên social bạn đã dùng khi đặt hàng để xem đơn</p>
        </header>

        <form onSubmit={submit} className="flex gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên Facebook / Zalo / IG của bạn"
            className="h-12 text-base"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
          />
          <Button type="submit" size="lg" disabled={lookup.isPending || !name.trim()} className="h-12">
            {lookup.isPending ? <Loader2Icon className="animate-spin" /> : <SearchIcon />}
            <span className="sr-only sm:not-sr-only">Tra cứu</span>
          </Button>
        </form>

        {lookup.isError && (
          <Card className="p-5 text-center text-sm">
            <p className="font-medium">{errorMessage(lookup.error)}</p>
            <p className="mt-1 text-muted-foreground">Hãy kiểm tra lại tên, hoặc nhắn shop để được hỗ trợ.</p>
            <ContactButton shop={shop.data} className="mt-4" />
          </Card>
        )}

        {result && (
          <>
            <div className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">
                Xin chào <b className="text-foreground">{result.socialName}</b>, bạn có {result.orders.length} đơn hàng.
              </p>
              {readyCount > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success/10 p-4 text-sm">
                  <CheckCircle2Icon className="mt-0.5 size-5 shrink-0 text-success" />
                  <div className="flex-1">
                    <p className="font-semibold">{readyCount} đơn đã soạn xong – bạn có thể đến nhận!</p>
                    <p className="text-muted-foreground">{shop.data?.contactNote ?? "Nhắn tin cho shop để hẹn chỗ nhận hàng nhé."}</p>
                    <ContactButton shop={shop.data} className="mt-3" />
                  </div>
                </div>
              )}
            </div>
            {result.orders.map((o) => (
              <PublicOrderCard key={o.code} order={o} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function ContactButton({ shop, className }: { shop?: PublicShopInfo; className?: string }) {
  if (!shop?.contactUrl) return null;
  return (
    <Button asChild variant="outline" size="sm" className={className}>
      <a href={shop.contactUrl} target="_blank" rel="noreferrer">
        <MessageCircleIcon /> Nhắn tin cho shop
      </a>
    </Button>
  );
}

function PublicOrderCard({ order }: { order: PublicOrder }) {
  const outstanding = order.total - order.paidAmount;
  return (
    <Card className={cn("overflow-hidden", order.status === "ready" && !order.cancelled && "border-success/50 ring-2 ring-success/20")}>
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
        <div>
          <p className="font-semibold">Đơn #{order.code}</p>
          <p className="text-xs text-muted-foreground">Đặt lúc {formatTime(order.createdAt)}</p>
        </div>
        {order.cancelled ? (
          <Badge variant="cancelled">
            <XCircleIcon /> Đã huỷ
          </Badge>
        ) : order.paymentStatus === "paid" ? (
          <Badge variant="paid">Đã thanh toán{order.paymentMethod ? ` · ${METHOD_LABEL[order.paymentMethod]}` : ""}</Badge>
        ) : (
          <Badge variant="unpaid">Chưa thanh toán</Badge>
        )}
      </div>

      <div className="flex flex-col gap-4 p-4">
        {!order.cancelled && <StatusStepper status={order.status} />}
        {order.status === "ready" && !order.cancelled && (
          <p className="rounded-lg bg-success/10 px-3 py-2 text-center text-sm font-medium text-success">Hàng đã sẵn sàng – nhắn tin cho shop để hẹn nhận</p>
        )}

        <ul className="flex flex-col gap-3">
          {order.items.map((item, i) => (
            <li key={i} className="flex items-center gap-3">
              <ProductImage imageKey={item.imageKey} name={item.name} className="size-14 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatVnd(item.unitPrice)} × {item.quantity}
                </p>
              </div>
              <p className="text-sm font-medium">{formatVnd(item.lineTotal)}</p>
            </li>
          ))}
        </ul>

        <dl className="flex flex-col gap-1 border-t pt-3 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Tiền hàng</dt>
            <dd>{formatVnd(order.subtotal)}</dd>
          </div>
          {order.feeAmount > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <dt>Phí cam</dt>
              <dd>{formatVnd(order.feeAmount)}</dd>
            </div>
          )}
          <div className="flex justify-between text-base font-semibold">
            <dt>Tổng cộng</dt>
            <dd className="text-primary">{formatVnd(order.total)}</dd>
          </div>
          {!order.cancelled && order.paymentStatus === "unpaid" && order.paidAmount > 0 && (
            <div className="flex justify-between font-medium text-destructive">
              <dt>Đã thanh toán {formatVnd(order.paidAmount)}, còn lại</dt>
              <dd>{formatVnd(outstanding)}</dd>
            </div>
          )}
        </dl>
      </div>
    </Card>
  );
}
