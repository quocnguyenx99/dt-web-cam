import { endOfDay, startOfDay, subDays } from "date-fns";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatVnd } from "@/lib/format";
import { useStats } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Preset = "today" | "7d" | "30d" | "all" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "all", label: "Cả đợt" },
  { value: "today", label: "Hôm nay" },
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" },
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
  const { campaign } = useCurrentCampaign();
  const [preset, setPreset] = useState<Preset>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, isPending, isPlaceholderData } = useStats({ ...rangeOf(preset, from, to), campaignId: campaign?.id });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Tổng kết</h1>
        <p className="text-sm text-muted-foreground">{campaign?.name}</p>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => setPreset(p.value)}
            aria-pressed={preset === p.value}
            className={cn("shrink-0 rounded-full border-2 px-3 py-1 text-sm font-semibold", preset === p.value ? "border-plum bg-plum text-white" : "bg-card")}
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
      <p className="text-xs text-muted-foreground">Tính theo ngày tạo đơn, chỉ gồm đơn đã xác nhận, không gồm đơn huỷ.</p>

      {isPending || !data ? (
        <Skeleton className="h-60" />
      ) : (
        <div className={cn("flex flex-col gap-3 transition-opacity", isPlaceholderData && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Tổng tiền đơn" value={formatVnd(data.total)} highlight />
            <Stat label="Số đơn" value={String(data.orderCount)} sub={`${data.byStatus.pending} chờ xác nhận, ${data.cancelled} huỷ`} />
            <Stat label="Tiền hàng" value={formatVnd(data.subtotal)} />
            <Stat label="Khuyến mãi" value={data.discountAmount > 0 ? `-${formatVnd(data.discountAmount)}` : formatVnd(0)} />
          </div>
          {data.feeAmount > 0 && (
            <Card className="p-4 text-sm">
              <Row label="Phí cam (đơn cũ)" value={formatVnd(data.feeAmount)} />
            </Card>
          )}
          {data.shippingFee > 0 && (
            <Card className="p-4 text-sm">
              <Row label="Phí ship đã báo khách" value={formatVnd(data.shippingFee)} />
            </Card>
          )}

          <Card className="flex flex-col gap-2 p-4 text-sm">
            <p className="font-semibold">Thu tiền</p>
            <Row label="Đã thu tiền mặt" value={formatVnd(data.paidCash)} />
            <Row label="Đã thu chuyển khoản" value={formatVnd(data.paidTransfer)} />
            <Row label={`Chưa thu (${data.unpaidCount} đơn)`} value={formatVnd(data.unpaid)} className="font-semibold text-destructive" />
          </Card>

          <Card className="flex flex-col gap-2 p-4 text-sm">
            <p className="font-semibold">Tiến độ</p>
            <Row label="Chờ xác nhận" value={String(data.byStatus.pending)} />
            <Row label="Đã tiếp nhận" value={String(data.byStatus.preparing)} />
            <Row label="Đã đủ hàng" value={String(data.byStatus.ready)} />
            <Row label="Đã giao" value={String(data.byStatus.delivered)} />
          </Card>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <Card className={cn("flex flex-col gap-1 p-4", highlight && "border-primary/40 bg-pink")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("font-display text-xl font-bold tabular-nums", highlight && "text-primary")}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </Card>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between", className)}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
