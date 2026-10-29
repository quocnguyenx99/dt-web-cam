import { CheckIcon, PackageIcon } from "lucide-react";
import { METHOD_LABEL, type OrderStatus, PAYMENT_LABEL, STATUS_SHORT } from "@shared/constants";
import type { OrderSummary } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { imageUrl } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ order }: { order: Pick<OrderSummary, "status" | "cancelledAt"> }) {
  if (order.cancelledAt !== null) return <Badge variant="cancelled">Đã huỷ</Badge>;
  return <Badge variant={order.status}>{STATUS_SHORT[order.status]}</Badge>;
}

export function PaymentBadge({ order }: { order: Pick<OrderSummary, "paymentStatus" | "paymentMethod" | "paidAmount" | "total"> }) {
  if (order.paymentStatus === "paid") {
    return (
      <Badge variant="paid">
        {PAYMENT_LABEL.paid}
        {order.paymentMethod ? ` · ${METHOD_LABEL[order.paymentMethod]}` : ""}
      </Badge>
    );
  }
  if (order.paidAmount > 0) {
    return <Badge variant="unpaid">Thu thêm {formatVnd(order.total - order.paidAmount)}</Badge>;
  }
  return <Badge variant="unpaid">{PAYMENT_LABEL.unpaid}</Badge>;
}

const STEPS: { key: OrderStatus; label: string }[] = [
  { key: "preparing", label: "Đang soạn" },
  { key: "ready", label: "Có thể nhận" },
  { key: "delivered", label: "Đã giao" },
];

export function StatusStepper({ status, cancelled }: { status: OrderStatus; cancelled?: boolean }) {
  const current = STEPS.findIndex((s) => s.key === status);
  return (
    <ol className={cn("flex items-start", cancelled && "opacity-40 grayscale")}>
      {STEPS.map((step, i) => {
        const done = i < current || (i === current && status === "delivered");
        const active = i === current;
        return (
          <li key={step.key} className="relative flex flex-1 flex-col items-center gap-1.5 text-center">
            {i > 0 && (
              <span className={cn("absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2", i <= current ? "bg-primary" : "bg-border")} />
            )}
            <span
              className={cn(
                "relative z-10 flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold",
                done && "border-primary bg-primary text-primary-foreground",
                active && !done && "border-primary bg-card text-primary ring-4 ring-primary/15",
                !done && !active && "border-border bg-card text-muted-foreground",
              )}
            >
              {done ? <CheckIcon className="size-4" /> : i + 1}
            </span>
            <span className={cn("text-xs", active ? "font-semibold text-foreground" : "text-muted-foreground")}>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ProductImage({ imageKey, name, className }: { imageKey: string | null; name: string; className?: string }) {
  const src = imageUrl(imageKey);
  if (src) return <img src={src} alt={name} loading="lazy" className={cn("rounded-lg bg-muted object-cover", className)} />;
  return (
    <div className={cn("flex items-center justify-center rounded-lg bg-accent text-accent-foreground", className)}>
      <PackageIcon className="size-1/3 opacity-60" />
    </div>
  );
}
