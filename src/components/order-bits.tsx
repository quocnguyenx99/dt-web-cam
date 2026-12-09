import { AlertCircleIcon, BanknoteIcon, CheckIcon, ClockIcon, LandmarkIcon, PackageIcon, StoreIcon, TicketIcon, TruckIcon } from "lucide-react";
import { FULFILLMENT_LABEL, type Fulfillment, ORDER_STATUSES, type OrderStatus, PAYMENT_LABEL, STATUS_SHORT } from "@shared/constants";
import type { OrderSummary } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { imageUrl } from "@/lib/api";
import { formatTime, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ order }: { order: Pick<OrderSummary, "status" | "cancelledAt"> }) {
  if (order.cancelledAt !== null) return <Badge variant="cancelled">Đã huỷ</Badge>;
  return <Badge variant={order.status}>{STATUS_SHORT[order.status]}</Badge>;
}

export function PaymentBadge({ order }: { order: Pick<OrderSummary, "paymentStatus" | "paymentMethod" | "paidAmount" | "total"> }) {
  if (order.paymentStatus === "paid") {
    const Icon = order.paymentMethod === "cash" ? BanknoteIcon : order.paymentMethod === "transfer" ? LandmarkIcon : CheckIcon;
    const label = order.paymentMethod === "cash" ? "Đã thu TM" : order.paymentMethod === "transfer" ? "Đã thu CK" : PAYMENT_LABEL.paid;
    return (
      <Badge variant="paid" className="rounded-full border-2 px-2.5 py-0.5 text-xs font-bold [&>svg]:size-3.5">
        <Icon /> {label}
      </Badge>
    );
  }
  if (order.paidAmount > 0) {
    return (
      <Badge variant="unpaid" className="rounded-full border-2 px-2.5 py-0.5 text-xs font-bold [&>svg]:size-3.5">
        <AlertCircleIcon /> Thu thêm {formatVnd(order.total - order.paidAmount)}
      </Badge>
    );
  }
  return (
    <Badge variant="unpaid" className="rounded-full border-2 px-2.5 py-0.5 text-xs font-bold [&>svg]:size-3.5">
      <ClockIcon /> {PAYMENT_LABEL.unpaid}
    </Badge>
  );
}

const FULFILLMENT_ICON: Record<Fulfillment, typeof TicketIcon> = {
  concert_day3: TicketIcon,
  concert_day4: TicketIcon,
  concert: TicketIcon,
  sg_pickup: StoreIcon,
  sg_ship: TruckIcon,
  sg_1012: StoreIcon,
  sg_1112: StoreIcon,
  sg_1212: StoreIcon,
  sg_1312: StoreIcon,
};

export function FulfillmentBadge({ fulfillment }: { fulfillment: Fulfillment }) {
  const Icon = FULFILLMENT_ICON[fulfillment];
  return (
    <Badge variant="place">
      <Icon /> {FULFILLMENT_LABEL[fulfillment]}
    </Badge>
  );
}

type StepTimes = Partial<Record<OrderStatus, number | null>>;

/** Tiến độ 4 bước; truyền `times` để hiện giờ của từng bước đã qua. */
export function StatusStepper({ status, cancelled, times }: { status: OrderStatus; cancelled?: boolean; times?: StepTimes }) {
  const current = ORDER_STATUSES.indexOf(status);
  return (
    <ol className={cn("flex items-start", cancelled && "opacity-40 grayscale")}>
      {ORDER_STATUSES.map((step, i) => {
        const done = i < current || (i === current && status === "delivered");
        const active = i === current;
        const time = times?.[step];
        return (
          <li key={step} className="relative flex flex-1 flex-col items-center gap-1 text-center">
            {i > 0 && <span className={cn("absolute top-4 right-1/2 h-1 w-full -translate-y-1/2 rounded-full", i <= current ? "bg-primary" : "bg-border")} />}
            <span
              className={cn(
                "relative z-10 flex size-8 items-center justify-center rounded-full border-2 font-display text-sm font-bold",
                done && "border-primary bg-primary text-primary-foreground",
                active && !done && "border-primary bg-pink text-primary",
                !done && !active && "border-border bg-card text-muted-foreground",
              )}
            >
              {done ? <CheckIcon className="size-4" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn("px-0.5 text-[11px] leading-tight", active ? "font-bold text-foreground" : "font-medium text-muted-foreground")}>{STATUS_SHORT[step]}</span>
            {time && (i <= current || done) && <span className="text-[10px] leading-tight font-medium text-muted-foreground">{formatTime(time)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function ProductImage({ imageKey, name, className }: { imageKey: string | null; name: string; className?: string }) {
  const src = imageUrl(imageKey);
  if (src) return <img src={src} alt={name} loading="lazy" className={cn("rounded-xl bg-muted object-cover", className)} />;
  return (
    <div className={cn("flex items-center justify-center rounded-xl bg-lavender text-info", className)}>
      <PackageIcon className="size-1/3 opacity-70" />
    </div>
  );
}
