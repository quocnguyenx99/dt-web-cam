import { BanknoteIcon, CheckIcon, ChevronRightIcon, LandmarkIcon, RotateCcwIcon, Undo2Icon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { METHOD_LABEL, type OrderStatus, type PaymentMethod, STATUS_SHORT } from "@shared/constants";
import type { OrderSummary, PurchaseRuleViolation } from "@shared/types";
import { PurchaseLimitDialog } from "@/components/purchase-limit-dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatVnd } from "@/lib/format";
import { useChangeOrderState } from "@/lib/queries";
import { cn } from "@/lib/utils";

const PREV: Partial<Record<OrderStatus, OrderStatus>> = { preparing: "pending", ready: "preparing", delivered: "ready" };

/** Nút 1 chạm: xác nhận / chuyển bước tiếp theo; thu tiền ở bước cuối (Đã giao). Mỗi thao tác đều có Hoàn tác. */
export function OrderQuickActions({ order, showBack = false, className }: { order: OrderSummary; showBack?: boolean; className?: string }) {
  const { change, isPending } = useChangeOrderState();
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);
  const [restoreViolation, setRestoreViolation] = useState<PurchaseRuleViolation | null>(null);
  const tag = `#${order.code} ${order.socialName}`;

  useEffect(() => {
    setMethod(null);
    setConfirmRejectOpen(false);
    setRestoreViolation(null);
  }, [order.id, order.status, order.paymentStatus, order.cancelledAt]);

  async function handleRestore(overrideLimit = false) {
    const ok = await change(
      order,
      overrideLimit ? { cancelled: false, overrideLimit: true } : { cancelled: false },
      `Đã khôi phục ${tag}`,
      overrideLimit ? undefined : { onLimitViolation: setRestoreViolation },
    );
    if (ok || overrideLimit) setRestoreViolation(null);
  }

  async function confirmReject() {
    await change(order, { cancelled: true }, `Đã từ chối ${tag}`);
    setConfirmRejectOpen(false);
  }

  if (order.cancelledAt !== null) {
    return (
      <>
        <div className={cn("flex flex-wrap gap-2", className)}>
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => void handleRestore(false)}>
            <RotateCcwIcon /> Khôi phục đơn
          </Button>
        </div>
        <PurchaseLimitDialog
          violation={restoreViolation}
          onClose={() => setRestoreViolation(null)}
          onConfirmOverride={() => handleRestore(true)}
          pending={isPending}
        />
      </>
    );
  }

  // Đơn khách tự đặt: shop xác nhận khi đã nhận ảnh bill qua inbox
  if (order.status === "pending") {
    return (
      <>
        <div className={cn("flex flex-wrap gap-2", className)}>
          <Button size="sm" disabled={isPending} onClick={() => change(order, { status: "preparing" }, `Đã xác nhận ${tag}`)}>
            <CheckIcon /> Xác nhận đơn
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" disabled={isPending} onClick={() => setConfirmRejectOpen(true)}>
            <XIcon /> Từ chối
          </Button>
        </div>
        <ConfirmDialog
          open={confirmRejectOpen}
          onOpenChange={setConfirmRejectOpen}
          title={`Từ chối & huỷ đơn #${order.code}?`}
          description={`Đơn của ${order.socialName} sẽ chuyển sang mục Đã huỷ và không còn tính vào kho hay doanh thu (có thể khôi phục lại sau).`}
          confirmLabel="Từ chối đơn"
          pending={isPending}
          onConfirm={confirmReject}
        />
      </>
    );
  }

  const prev = PREV[order.status];

  if (order.status === "preparing") {
    return (
      <div className={cn("flex flex-wrap gap-2", className)}>
        {showBack && prev && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { status: prev }, `${tag}: về "${STATUS_SHORT[prev]}"`)}>
            <Undo2Icon /> Về "{STATUS_SHORT[prev]}"
          </Button>
        )}
        <Button size="sm" disabled={isPending} onClick={() => change(order, { status: "ready" }, `${tag}: ${STATUS_SHORT.ready}`)}>
          Đủ hàng <ChevronRightIcon />
        </Button>
      </div>
    );
  }

  if (order.status === "ready") {
    if (order.paymentStatus === "paid") {
      return (
        <div className={cn("flex flex-wrap items-center gap-2", className)}>
          {showBack && prev && (
            <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { status: prev }, `${tag}: về "${STATUS_SHORT[prev]}"`)}>
              <Undo2Icon /> Về "{STATUS_SHORT[prev]}"
            </Button>
          )}
          <span className="inline-flex items-center gap-1 rounded-full border-2 border-success/50 bg-mint px-2.5 py-1 text-xs font-bold text-success">
            <CheckIcon className="size-3.5" strokeWidth={3} />
            Đã thu trước{order.paymentMethod ? ` (${METHOD_LABEL[order.paymentMethod]})` : ""}
          </span>
          <Button size="sm" variant="success" disabled={isPending} onClick={() => change(order, { status: "delivered" }, `${tag}: ${STATUS_SHORT.delivered}`)}>
            Đã giao <ChevronRightIcon />
          </Button>
        </div>
      );
    }

    return (
      <div className={cn("flex w-full flex-col gap-2 rounded-xl border-2 border-border bg-muted/40 p-2.5", className)}>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Hình thức thanh toán khi giao">
          <span className="text-xs font-bold text-foreground">Thu tiền khi giao:</span>
          {(["cash", "transfer"] as const).map((m) => {
            const active = method === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={isPending}
                onClick={() => setMethod(active ? null : m)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-bold transition-colors",
                  active ? "border-primary bg-pink text-foreground" : "border-border bg-card text-foreground hover:bg-accent",
                )}
              >
                <span
                  className={cn(
                    "flex size-3.5 items-center justify-center rounded-sm border",
                    active ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card",
                  )}
                >
                  {active && <CheckIcon className="size-2.5" strokeWidth={3} />}
                </span>
                {m === "cash" ? <BanknoteIcon className="size-3.5" /> : <LandmarkIcon className="size-3.5" />}
                {METHOD_LABEL[m]}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showBack && prev && (
            <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { status: prev }, `${tag}: về "${STATUS_SHORT[prev]}"`)}>
              <Undo2Icon /> Về "{STATUS_SHORT[prev]}"
            </Button>
          )}
          <Button
            size="sm"
            variant="success"
            disabled={isPending || !method}
            onClick={() => {
              if (!method) return;
              change(
                order,
                { status: "delivered", paymentStatus: "paid", paymentMethod: method },
                `${tag}: Đã giao · Đã thu ${METHOD_LABEL[method]} (${formatVnd(order.total)})`,
              );
            }}
          >
            Đã giao <ChevronRightIcon />
          </Button>
          {!method && <span className="text-xs font-medium text-muted-foreground">Tick Tiền mặt hoặc Chuyển khoản</span>}
        </div>
      </div>
    );
  }

  // order.status === "delivered"
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {showBack && prev && (
        <Button size="sm" variant="outline" disabled={isPending} onClick={() => change(order, { status: prev }, `${tag}: về "${STATUS_SHORT[prev]}"`)}>
          <Undo2Icon /> Về "{STATUS_SHORT[prev]}"
        </Button>
      )}
      {order.paymentStatus === "paid" ? (
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          disabled={isPending}
          onClick={() => change(order, { paymentStatus: "unpaid" }, `${tag}: chuyển về Chưa thu`)}
        >
          Bỏ đánh dấu đã thu{order.paymentMethod ? ` (${METHOD_LABEL[order.paymentMethod]})` : ""}
        </Button>
      ) : (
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
      )}
    </div>
  );
}
