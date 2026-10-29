import { endOfDay, startOfDay, subDays } from "date-fns";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVnd } from "@/lib/format";
import { useStats } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Preset = "today" | "7d" | "30d" | "all" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "today", label: "Hôm nay" },
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" },
  { value: "all", label: "Tất cả" },
  { value: "custom", label: "Tuỳ chọn" },
];

function rangeOf(preset: Preset, from: string, to: string): { from?: number; to?: number } {
  const now = new Date();
  switch (preset) {
    case "today":
      return { from: startOfDay(now).getTime() };
    case "7d":
      return { from: startOfDay(subDays(now, 6)).getTime() };
    case "30d":
      return { from: startOfDay(subDays(now, 29)).getTime() };
    case "custom":
      return {
        from: from ? startOfDay(new Date(from)).getTime() : undefined,
        to: to ? endOfDay(new Date(to)).getTime() : undefined,
      };
    default:
      return {};
  }
}

export default function StatsPage() {
  const [preset, setPreset] = useState<Preset>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, isPending, isPlaceholderData } = useStats(rangeOf(preset, from, to));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-bold">Tổng kết</h1>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => setPreset(p.value)}
            className={cn("shrink-0 rounded-full border px-3 py-1 text-sm", preset === p.value ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === "custom" && (
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" />
        </div>
      )}
      <p className="text-xs text-muted-foreground">Tính theo ngày tạo đơn, không gồm đơn đã huỷ.</p>

      {isPending || !data ? (
        <Skeleton className="h-60" />
      ) : (
        <div className={cn("flex flex-col gap-3 transition-opacity", isPlaceholderData && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Tổng tiền đơn" value={formatVnd(data.total)} highlight />
            <Stat label="Số đơn" value={String(data.orderCount)} sub={`${data.cancelled} đơn huỷ`} />
            <Stat label="Tiền hàng" value={formatVnd(data.subtotal)} />
            <Stat label="Phí cam (tiền công)" value={formatVnd(data.feeAmount)} />
          </div>

          <Card className="flex flex-col gap-2 p-4 text-sm">
            <p className="font-semibold">Thu tiền</p>
            <Row label="Đã thu tiền mặt" value={formatVnd(data.paidCash)} />
            <Row label="Đã thu chuyển khoản" value={formatVnd(data.paidTransfer)} />
            <Row label={`Chưa thu (${data.unpaidCount} đơn)`} value={formatVnd(data.unpaid)} className="font-semibold text-destructive" />
          </Card>

          <Card className="flex flex-col gap-2 p-4 text-sm">
            <p className="font-semibold">Tiến độ</p>
            <Row label="Đang soạn" value={String(data.byStatus.preparing)} />
            <Row label="Sẵn sàng nhận" value={String(data.byStatus.ready)} />
            <Row label="Đã giao" value={String(data.byStatus.delivered)} />
          </Card>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <Card className={cn("flex flex-col gap-1 p-4", highlight && "border-primary/40 bg-primary/5")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-bold", highlight && "text-primary")}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </Card>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between", className)}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
