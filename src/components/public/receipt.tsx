import { forwardRef } from "react";
import { FULFILLMENT_LABEL, METHOD_LABEL } from "@shared/constants";
import type { PublicOrder, PublicShopInfo } from "@shared/types";
import { StatusStepper } from "@/components/order-bits";
import { formatTime, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

function Row({ label, value, strong, className, valueClassName }: { label: string; value: string; strong?: boolean; className?: string; valueClassName?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <dt className={strong ? "font-display text-lg font-extrabold text-foreground" : "font-medium text-[var(--reading-muted)]"}>{label}</dt>
      <dd className={cn("tabular-nums", strong ? "font-display text-2xl font-extrabold text-foreground" : "font-bold text-foreground", valueClassName)}>{value}</dd>
    </div>
  );
}

/** Bill dạng phiếu in: số đơn to như con dấu, bảng món, tổng và tiến độ. */
export const Receipt = forwardRef<HTMLDivElement, { order: PublicOrder; shop?: PublicShopInfo; className?: string }>(function Receipt(
  { order, shop, className },
  ref,
) {
  const due = Math.max(0, order.total - order.paidAmount);
  const quantity = order.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <div ref={ref} className={cn("receipt-edge relative bg-card px-5 py-7 text-sm text-foreground", className)}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-display text-xl leading-tight font-extrabold text-foreground">{shop?.shopName ?? ""}</p>
          <p className="font-medium text-[var(--reading-muted)]">{order.campaignName}</p>
          <p className="mt-2 font-medium text-[var(--reading-muted)]">Đặt lúc {formatTime(order.createdAt)}</p>
          <p className="font-bold text-foreground">{order.socialName}</p>
        </div>
        <div
          className={cn(
            "flex size-24 shrink-0 -rotate-6 flex-col items-center justify-center rounded-full border-[3px] border-dashed",
            order.cancelled ? "border-[var(--reading-muted)] bg-muted text-foreground" : "border-primary bg-pink text-foreground",
          )}
          aria-label={`Số đơn ${order.code}`}
        >
          <span className="text-[11px] leading-none font-bold">Số đơn</span>
          <span className="font-display text-4xl leading-none font-extrabold tabular-nums">#{order.code}</span>
        </div>
      </header>

      {order.cancelled && <p className="mt-4 rounded-xl bg-muted px-3 py-2 text-center font-bold text-foreground">Đơn này đã huỷ</p>}

      <div className="tear-line my-5 h-0.5" />

      <ul className="flex flex-col gap-2.5">
        {order.items.map((item, i) => (
          <li key={i}>
            <p className="font-semibold text-foreground">{item.name}</p>
            <p className="flex justify-between font-medium text-[var(--reading-muted)] tabular-nums">
              <span>
                <b className="font-bold text-foreground">{item.quantity}</b> × {formatVnd(item.unitPrice)}
              </span>
              <span className="font-bold text-foreground">{formatVnd(item.lineTotal)}</span>
            </p>
          </li>
        ))}
      </ul>

      <div className="tear-line my-5 h-0.5" />

      <dl className="flex flex-col gap-1">
        <Row label={`Tiền hàng (${quantity} món)`} value={formatVnd(order.subtotal)} />
        {order.discountAmount > 0 && (
          <Row label="Khuyến mãi" value={`-${formatVnd(order.discountAmount)}`} valueClassName="text-success font-bold" />
        )}
        {order.feeAmount > 0 && <Row label="Phí cam" value={formatVnd(order.feeAmount)} />}
        {order.fulfillment === "sg_ship" && <Row label="Phí ship" value={order.shippingFee === null ? "Shop báo sau" : formatVnd(order.shippingFee)} />}
        <Row label="Tổng cộng" value={formatVnd(order.total)} strong className="mt-2" />
        {order.paymentStatus === "paid" ? (
          <p className="text-right font-bold text-success">Đã thanh toán{order.paymentMethod ? ` (${METHOD_LABEL[order.paymentMethod]})` : ""}</p>
        ) : order.paidAmount > 0 ? (
          <p className="text-right font-bold text-foreground">
            Đã trả {formatVnd(order.paidAmount)}, còn {formatVnd(due)}
          </p>
        ) : (
          <p className="text-right font-semibold text-[var(--reading-muted)]">Chưa thanh toán</p>
        )}
        {!order.cancelled && (
          <p className="mt-2 rounded-xl bg-muted/80 px-3 py-2 text-center text-xs font-medium text-foreground">
            Thanh toán tiền mặt hoặc chuyển khoản trực tiếp khi nhận hàng.
          </p>
        )}
      </dl>

      <div className="tear-line my-5 h-0.5" />

      <section className="flex flex-col gap-1">
        <p className="font-bold text-foreground">{FULFILLMENT_LABEL[order.fulfillment]}</p>
        {order.fulfillment === "sg_ship" && (
          <p className="font-medium text-[var(--reading-muted)]">
            {order.recipientName}, {order.recipientPhoneMasked}
            <br />
            {order.recipientAddressMasked}
          </p>
        )}
        {order.customerNote && <p className="font-medium text-[var(--reading-muted)]">Ghi chú: {order.customerNote}</p>}
      </section>

      {!order.cancelled && (
        <div className="mt-5">
          <StatusStepper
            status={order.status}
            times={{ pending: order.createdAt, preparing: order.confirmedAt, ready: order.readyAt, delivered: order.deliveredAt }}
          />
        </div>
      )}
    </div>
  );
});
