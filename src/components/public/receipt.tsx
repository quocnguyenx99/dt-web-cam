import QRCode from "qrcode";
import { forwardRef, useEffect, useState } from "react";
import { FULFILLMENT_LABEL, METHOD_LABEL } from "@shared/constants";
import type { PublicOrder, PublicShopInfo } from "@shared/types";
import { buildVietQr } from "@shared/vietqr";
import { StatusStepper } from "@/components/order-bits";
import { formatTime, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

function useQrDataUrl(payload: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!payload) return setUrl(null);
    let alive = true;
    QRCode.toDataURL(payload, { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#3b2340", light: "#ffffff" } })
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [payload]);
  return url;
}

function Row({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <dt className={strong ? "font-display text-lg font-bold" : "text-muted-foreground"}>{label}</dt>
      <dd className={cn("tabular-nums", strong ? "font-display text-2xl font-extrabold text-primary" : "font-medium")}>{value}</dd>
    </div>
  );
}

/** Bill dạng phiếu in: số đơn to như con dấu, bảng món, tổng, tiến độ và QR chuyển khoản. */
export const Receipt = forwardRef<HTMLDivElement, { order: PublicOrder; shop?: PublicShopInfo; className?: string; showQr?: boolean }>(function Receipt(
  { order, shop, className, showQr = true },
  ref,
) {
  const due = Math.max(0, order.total - order.paidAmount);
  const canPay = showQr && !order.cancelled && order.paymentStatus === "unpaid" && !!shop?.bankBin && !!shop.bankAccount && due > 0;
  const qr = useQrDataUrl(canPay ? buildVietQr({ bin: shop!.bankBin!, account: shop!.bankAccount!, amount: due, note: `DON ${order.code}` }) : null);
  const quantity = order.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <div ref={ref} className={cn("receipt-edge relative bg-card px-5 py-7 text-sm text-card-foreground", className)}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-display text-xl leading-tight font-bold">{shop?.shopName ?? ""}</p>
          <p className="text-muted-foreground">{order.campaignName}</p>
          <p className="mt-2 text-muted-foreground">Đặt lúc {formatTime(order.createdAt)}</p>
          <p className="font-semibold">{order.socialName}</p>
        </div>
        <div
          className={cn(
            "flex size-24 shrink-0 -rotate-6 flex-col items-center justify-center rounded-full border-[3px] border-dashed",
            order.cancelled ? "border-muted-foreground text-muted-foreground" : "border-primary bg-pink text-primary",
          )}
          aria-label={`Số đơn ${order.code}`}
        >
          <span className="text-[11px] leading-none font-semibold">Số đơn</span>
          <span className="font-display text-4xl leading-none font-extrabold tabular-nums">#{order.code}</span>
        </div>
      </header>

      {order.cancelled && <p className="mt-4 rounded-xl bg-muted px-3 py-2 text-center font-semibold text-muted-foreground">Đơn này đã huỷ</p>}

      <div className="tear-line my-5 h-0.5" />

      <ul className="flex flex-col gap-2.5">
        {order.items.map((item, i) => (
          <li key={i}>
            <p className="font-medium">{item.name}</p>
            <p className="flex justify-between text-muted-foreground tabular-nums">
              <span>
                {item.quantity} × {formatVnd(item.unitPrice)}
              </span>
              <span className="font-medium text-foreground">{formatVnd(item.lineTotal)}</span>
            </p>
          </li>
        ))}
      </ul>

      <div className="tear-line my-5 h-0.5" />

      <dl className="flex flex-col gap-1">
        <Row label={`Tiền hàng (${quantity} món)`} value={formatVnd(order.subtotal)} />
        {order.feeAmount > 0 && <Row label="Phí cam" value={formatVnd(order.feeAmount)} />}
        {order.fulfillment === "sg_ship" && <Row label="Phí ship" value={order.shippingFee === null ? "Shop báo sau" : formatVnd(order.shippingFee)} />}
        <Row label="Tổng cộng" value={formatVnd(order.total)} strong className="mt-2" />
        {order.paymentStatus === "paid" ? (
          <p className="text-right font-semibold text-success">Đã thanh toán{order.paymentMethod ? ` (${METHOD_LABEL[order.paymentMethod]})` : ""}</p>
        ) : order.paidAmount > 0 ? (
          <p className="text-right font-semibold text-accent-foreground">
            Đã trả {formatVnd(order.paidAmount)}, còn {formatVnd(due)}
          </p>
        ) : (
          <p className="text-right text-muted-foreground">Chưa thanh toán</p>
        )}
      </dl>

      <div className="tear-line my-5 h-0.5" />

      <section className="flex flex-col gap-1">
        <p className="font-semibold">{FULFILLMENT_LABEL[order.fulfillment]}</p>
        {order.fulfillment === "sg_ship" && (
          <p className="text-muted-foreground">
            {order.recipientName}, {order.recipientPhoneMasked}
            <br />
            {order.recipientAddressMasked}
          </p>
        )}
        {order.customerNote && <p className="text-muted-foreground">Ghi chú: {order.customerNote}</p>}
      </section>

      {!order.cancelled && (
        <div className="mt-5">
          <StatusStepper
            status={order.status}
            times={{ pending: order.createdAt, preparing: order.confirmedAt, ready: order.readyAt, delivered: order.deliveredAt }}
          />
        </div>
      )}

      {canPay && (
        <section className="mt-6 flex items-center gap-4 rounded-2xl bg-lavender/60 p-3">
          {qr ? <img src={qr} alt="QR chuyển khoản" className="size-28 shrink-0 rounded-xl bg-white p-1" /> : <div className="size-28 shrink-0 rounded-xl bg-white" />}
          <div className="min-w-0 text-[13px] leading-snug">
            <p className="font-semibold text-secondary-foreground">Quét để chuyển khoản</p>
            <p>{shop?.bankName}</p>
            <p className="font-semibold tabular-nums">{shop?.bankAccount}</p>
            {shop?.bankAccountName && <p className="truncate">{shop.bankAccountName}</p>}
            <p className="mt-1">
              Nội dung: <b>DON {order.code}</b>
            </p>
          </div>
        </section>
      )}
    </div>
  );
});
