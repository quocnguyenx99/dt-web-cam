import { BanknoteIcon, CheckIcon, ChevronRightIcon, LandmarkIcon, RotateCcwIcon, Undo2Icon, XIcon } from "lucide-react";
import { METHOD_LABEL, type OrderStatus, STATUS_SHORT } from "@shared/constants";
import type { OrderSummary } from "@shared/types";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/format";
import { useChangeOrderState } from "@/lib/queries";
import { cn } from "@/lib/utils";

const NEXT: Partial<Record<OrderStatus, OrderStatus>> = { preparing: "ready", ready: "delivered" };
const PREV: Partial<Record<OrderStatus, OrderStatus>> = { preparing: "pending", ready: "preparing", delivered: "ready" };
const NEXT_LABEL: Partial<Record<OrderStatus, string>> = { preparing: "Đủ hàng", ready: "Đã giao" };

/** Nút 1 chạm: xác nhận / chuyển bước tiếp theo + đánh dấu đã thu (TM/CK). Mỗi thao tác đều có Hoàn tác. */
export function OrderQuickActions({ order, showBack = false, className }: { order: OrderSummary; showBack?: boolean; className?: string }) {
  const { change, isPending } = useChangeOrderState();
  const tag = `#${order.code} ${order.socialName}`;

  if (order.cancelledAt !== null) {
    return (
      <div className={cn("flex flex-wrap gap-2", className)}>
        <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { cancelled: false }, `Đã khôi phục ${tag}`)}>
          <RotateCcwIcon /> Khôi phục đơn
        </Button>
      </div>
    );
  }

  // Đơn khách tự đặt: shop xác nhận khi đã nhận ảnh bill qua inbox
  if (order.status === "pending") {
    return (
      <div className={cn("flex flex-wrap gap-2", className)}>
        <Button size="sm" disabled={isPending} onClick={() => change(order, { status: "preparing" }, `Đã xác nhận ${tag}`)}>
          <CheckIcon /> Xác nhận đơn
        </Button>
        <Button size="sm" variant="outline" className="text-destructive" disabled={isPending} onClick={() => change(order, { cancelled: true }, `Đã từ chối ${tag}`)}>
          <XIcon /> Từ chối
        </Button>
      </div>
    );
  }

  const next = NEXT[order.status];
  const prev = PREV[order.status];
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {showBack && prev && (
        <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { status: prev }, `${tag}: về "${STATUS_SHORT[prev]}"`)}>
          <Undo2Icon /> Về "{STATUS_SHORT[prev]}"
        </Button>
      )}
      {next && (
        <Button
          size="sm"
          variant={next === "ready" ? "default" : "success"}
          disabled={isPending}
          onClick={() => change(order, { status: next }, `${tag}: ${STATUS_SHORT[next]}`)}
        >
          {NEXT_LABEL[order.status]} <ChevronRightIcon />
        </Button>
      )}
      {order.paymentStatus === "unpaid" ? (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => change(order, { paymentStatus: "paid", paymentMethod: "cash" }, `${tag}: đã thu ${formatVnd(order.total)} tiền mặt`)}
          >
            <BanknoteIcon /> Thu TM
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => change(order, { paymentStatus: "paid", paymentMethod: "transfer" }, `${tag}: đã nhận ${formatVnd(order.total)} chuyển khoản`)}
          >
            <LandmarkIcon /> Thu CK
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          disabled={isPending}
          onClick={() => change(order, { paymentStatus: "unpaid" }, `${tag}: chuyển về Chưa thu`)}
        >
          Bỏ đánh dấu đã thu{order.paymentMethod ? ` (${METHOD_LABEL[order.paymentMethod]})` : ""}
        </Button>
      )}
    </div>
  );
}
