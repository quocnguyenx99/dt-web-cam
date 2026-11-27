import { ArrowLeftIcon, BanIcon, CopyIcon, LinkIcon, PencilIcon, PlusIcon, ScissorsIcon, UserIcon } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import {
  ADDED_LATER_THRESHOLD_MS,
  FEE_MODE_LABEL,
  type FeeMode,
  FULFILLMENT_LABEL,
  type Fulfillment,
  METHOD_LABEL,
  type OrderStatus,
  type PaymentMethod,
  PLATFORM_LABEL,
  STATUS_SHORT,
} from "@shared/constants";
import type { OrderDetail, OrderEvent } from "@shared/types";
import { OrderQuickActions } from "@/components/order-actions";
import { FulfillmentBadge, PaymentBadge, ProductImage, StatusBadge, StatusStepper } from "@/components/order-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { formatTime, formatVnd } from "@/lib/format";
import { billLink, buildOrderMessage } from "@/lib/order-message";
import { useChangeOrderState, useOrder, useSettings, useSplitOrder } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function OrderDetailPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { data: order, isPending } = useOrder(id);
  const settings = useSettings();
  const { change, isPending: changing } = useChangeOrderState();
  const [splitting, setSplitting] = useState(false);

  if (isPending) return <Skeleton className="h-80" />;
  if (!order) return <p className="py-10 text-center text-muted-foreground">Không tìm thấy đơn hàng</p>;

  const isOpen = !order.cancelledAt && order.status !== "delivered";
  const tag = `#${order.code} ${order.socialName}`;

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.error("Trình duyệt không cho copy, hãy thử lại");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Quay lại">
          <ArrowLeftIcon />
        </Button>
        <h1 className="flex-1 text-xl font-bold">Đơn #{order.code}</h1>
        {isOpen && (
          <Button asChild variant="outline" size="sm">
            <Link to={`/admin/orders/${order.id}/edit`}>
              <PencilIcon /> Sửa đơn
            </Link>
          </Button>
        )}
      </div>

      <Card className="flex flex-col gap-4 p-4">
        <Link to={`/admin/customers/${order.customerId}`} className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <UserIcon className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{order.socialName}</p>
            <p className="text-xs text-muted-foreground">
              {order.customer.platform ? `${PLATFORM_LABEL[order.customer.platform]}, ` : ""}
              {order.source === "customer" ? "khách tự đặt" : "tạo"} {formatTime(order.createdAt)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StatusBadge order={order} />
            <PaymentBadge order={order} />
          </div>
        </Link>
        <StatusStepper
          status={order.status}
          cancelled={!!order.cancelledAt}
          times={{ pending: order.createdAt, preparing: order.confirmedAt, ready: order.readyAt, delivered: order.deliveredAt }}
        />
        <OrderQuickActions order={order} showBack />
        {order.paymentStatus === "paid" && (
          <PaymentMethodSwitch
            method={order.paymentMethod}
            disabled={changing}
            onChange={(m) => change(order, { paymentMethod: m }, `${tag}: đổi sang ${METHOD_LABEL[m]}`)}
          />
        )}
      </Card>

      <Card className="divide-y">
        {order.items.map((item) => (
          <div key={item.id} className="flex items-center gap-3 p-3">
            <ProductImage imageKey={item.imageKey} name={item.name} className="size-14 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{item.name}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {formatVnd(item.unitPrice)} × {item.quantity}
                {item.addedAt - order.createdAt > ADDED_LATER_THRESHOLD_MS && <Badge variant="new">Mới thêm {formatTime(item.addedAt)}</Badge>}
              </p>
            </div>
            <p className="text-sm font-semibold">{formatVnd(item.lineTotal)}</p>
          </div>
        ))}
        <dl className="flex flex-col gap-1 p-4 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Tiền hàng</dt>
            <dd>{formatVnd(order.subtotal)}</dd>
          </div>
          {order.discountAmount > 0 && (
            <div className="flex justify-between font-medium text-success">
              <dt>Khuyến mãi</dt>
              <dd>-{formatVnd(order.discountAmount)}</dd>
            </div>
          )}
          {order.feeAmount > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <dt>
                Phí cam ({FEE_MODE_LABEL[order.feeMode].toLowerCase()}
                {order.feeMode === "per_item" ? ` ${formatVnd(order.feeRate)}/món` : ""})
              </dt>
              <dd>{formatVnd(order.feeAmount)}</dd>
            </div>
          )}
          {order.fulfillment === "sg_ship" && (
            <div className="flex justify-between text-muted-foreground">
              <dt>Phí ship</dt>
              <dd>{order.shippingFee === null ? "Báo sau" : formatVnd(order.shippingFee)}</dd>
            </div>
          )}
          <div className="flex justify-between text-base font-semibold">
            <dt>Tổng cộng</dt>
            <dd className="text-primary">{formatVnd(order.total)}</dd>
          </div>
          {order.paymentStatus === "unpaid" && order.paidAmount > 0 && (
            <div className="flex justify-between font-medium text-destructive">
              <dt>Đã thu {formatVnd(order.paidAmount)}, cần thu thêm</dt>
              <dd>{formatVnd(order.total - order.paidAmount)}</dd>
            </div>
          )}
        </dl>
      </Card>

      <Card className="flex flex-col gap-2 p-4 text-sm">
        <FulfillmentBadge fulfillment={order.fulfillment} />
        {order.fulfillment === "sg_ship" && (
          <p className="whitespace-pre-wrap">
            {order.recipientName}, {order.recipientPhone}
            <br />
            {order.recipientAddress}
          </p>
        )}
        {order.customerNote && <p className="rounded-xl bg-butter/60 px-3 py-2">Khách ghi: {order.customerNote}</p>}
        {order.noteInternal && <p className="rounded-xl bg-muted px-3 py-2 whitespace-pre-wrap">Ghi chú nội bộ: {order.noteInternal}</p>}
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => copy(buildOrderMessage(order, settings.data?.shopName ?? ""), "Đã copy tin nhắn, dán vào inbox cho khách")}>
          <CopyIcon /> Copy tin nhắn
        </Button>
        <Button variant="outline" onClick={() => copy(billLink(order), "Đã copy link bill")}>
          <LinkIcon /> Copy link bill
        </Button>
        <Button asChild variant="outline">
          <Link to={`/admin/orders/new?customerId=${order.customerId}`}>
            <PlusIcon /> Đơn mới cho khách
          </Link>
        </Button>
        {isOpen && order.items.length > 1 && (
          <Button variant="outline" onClick={() => setSplitting(true)}>
            <ScissorsIcon /> Tách món
          </Button>
        )}
        {!order.cancelledAt && (
          <Button
            variant="outline"
            className="text-destructive"
            disabled={changing}
            onClick={() => {
              if (confirm(`Huỷ đơn #${order.code}? Có thể khôi phục lại sau.`)) change(order, { cancelled: true }, `Đã huỷ ${tag}`);
            }}
          >
            <BanIcon /> Huỷ đơn
          </Button>
        )}
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-bold">Lịch sử</h2>
        <ol className="flex flex-col gap-3 border-l-2 pl-4">
          {order.events.map((e) => (
            <li key={e.id} className="relative text-sm">
              <span className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full bg-primary" />
              <p>{describeEvent(e)}</p>
              <p className="text-xs text-muted-foreground">
                {formatTime(e.createdAt)}
                {e.actor ? ` · ${e.actor}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <SplitDialog order={order} open={splitting} onOpenChange={setSplitting} />
    </div>
  );
}

function PaymentMethodSwitch({ method, disabled, onChange }: { method: PaymentMethod | null; disabled: boolean; onChange: (m: PaymentMethod) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Hình thức:</span>
      <div className="inline-flex rounded-lg bg-muted p-0.5">
        {(["cash", "transfer"] as const).map((m) => (
          <button
            key={m}
            type="button"
            disabled={disabled}
            onClick={() => m !== method && onChange(m)}
            className={cn("rounded-md px-3 py-1 text-sm", m === method ? "bg-card font-medium shadow-sm" : "text-muted-foreground")}
          >
            {METHOD_LABEL[m]}
          </button>
        ))}
      </div>
    </div>
  );
}

function SplitDialog({ order, open, onOpenChange }: { order: OrderDetail; open: boolean; onOpenChange: (v: boolean) => void }) {
  const split = useSplitOrder();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Set<number>>(new Set());

  async function submit() {
    try {
      const res = await split.mutateAsync({ id: order.id, itemIds: [...selected] });
      toast.success(`Đã tách sang đơn mới #${res.created.code}`);
      onOpenChange(false);
      setSelected(new Set());
      navigate(`/admin/orders/${res.created.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tách món sang đơn mới</DialogTitle>
          <DialogDescription>Dùng khi gộp nhầm hoặc khách muốn nhận làm 2 lần. Đơn mới cùng khách, cùng cách nhận hàng, "Chưa thu".</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col divide-y rounded-xl border">
          {order.items.map((i) => (
            <label key={i.id} className="flex items-center gap-3 p-3">
              <input
                type="checkbox"
                className="size-5 accent-[var(--primary)]"
                checked={selected.has(i.id)}
                onChange={(e) => {
                  const next = new Set(selected);
                  e.target.checked ? next.add(i.id) : next.delete(i.id);
                  setSelected(next);
                }}
              />
              <span className="flex-1 text-sm">
                {i.name} ×{i.quantity}
              </span>
              <span className="text-sm">{formatVnd(i.lineTotal)}</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={!selected.size || selected.size === order.items.length || split.isPending}>
            Tách {selected.size} món
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function feeText(v: string | null) {
  if (!v) return "";
  const [mode, rate] = v.split(":");
  return `${FEE_MODE_LABEL[mode as FeeMode] ?? mode} ${formatVnd(Number(rate))}`;
}

function paymentText(v: string | null) {
  if (!v || v === "unpaid") return "Chưa thu";
  const method = v.split(":")[1] as PaymentMethod;
  return `Đã thu${method ? ` (${METHOD_LABEL[method]})` : ""}`;
}

function describeEvent(e: OrderEvent): string {
  switch (e.action) {
    case "create":
      return "Tạo đơn";
    case "status":
      return `${STATUS_SHORT[e.fromValue as OrderStatus]} → ${STATUS_SHORT[e.toValue as OrderStatus]}`;
    case "auto_status":
      return 'Tự chuyển về "Đã tiếp nhận" vì thêm món';
    case "customer":
      return `Đổi khách: ${e.fromValue ?? "?"} → ${e.toValue}`;
    case "fulfillment":
      return `Đổi cách nhận: ${FULFILLMENT_LABEL[e.fromValue as Fulfillment]} → ${FULFILLMENT_LABEL[e.toValue as Fulfillment]}`;
    case "ship_info":
      return "Cập nhật thông tin ship";
    case "shipping_fee":
      return `Phí ship: ${e.fromValue ? formatVnd(Number(e.fromValue)) : "báo sau"} → ${e.toValue ? formatVnd(Number(e.toValue)) : "báo sau"}`;
    case "payment":
      return `${paymentText(e.fromValue)} → ${paymentText(e.toValue)}`;
    case "payment_method":
      return `Đổi hình thức: ${METHOD_LABEL[e.fromValue as PaymentMethod] ?? "?"} → ${METHOD_LABEL[e.toValue as PaymentMethod]}`;
    case "auto_unpaid":
      return `Tự chuyển "Chưa thu" vì thêm món (đã thu ${formatVnd(Number(e.fromValue))}, cần thu thêm ${formatVnd(Number(e.toValue))})`;
    case "cancel":
      return "Huỷ đơn";
    case "auto_cancel_limit":
      return e.toValue ? `Tự huỷ do vượt giới hạn mua: ${e.toValue}` : "Tự huỷ do vượt giới hạn mua";
    case "restore":
      return "Khôi phục đơn";
    case "items":
      return `Sửa món: ${e.toValue}`;
    case "fee":
      return `Đổi phí cam: ${feeText(e.fromValue)} → ${feeText(e.toValue)}`;
    case "note":
      return e.toValue ? `Ghi chú: ${e.toValue}` : "Xoá ghi chú";
    case "split_out":
      return `Tách món sang đơn #${e.toValue}`;
    case "split_in":
      return `Tách từ đơn #${e.fromValue}: ${e.toValue}`;
    default:
      return e.action;
  }
}
