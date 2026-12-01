import { ExternalLinkIcon, FileSpreadsheetIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { SheetsExportResult } from "@shared/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatVnd } from "@/lib/format";
import { type StatsWhere, useExportSheets, useSheetsSyncStatus, useStats } from "@/lib/queries";
import { cn } from "@/lib/utils";

const WHERE_FILTERS: { value: StatsWhere; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "concert_day3", label: "Concert Day 3" },
  { value: "concert_day4", label: "Concert Day 4" },
  { value: "sg", label: "Sài Gòn" },
];

const vnHourMinuteFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatSyncHour(ms: number): string {
  return vnHourMinuteFormatter.format(ms);
}

export default function StatsPage() {
  const { campaign } = useCurrentCampaign();
  const [where, setWhere] = useState<StatsWhere>("all");
  const [lastExport, setLastExport] = useState<SheetsExportResult | null>(null);
  const { data, isPending, isPlaceholderData } = useStats({ campaignId: campaign?.id, where });
  const { data: syncStatus } = useSheetsSyncStatus(campaign?.id);
  const exportSheets = useExportSheets();

  async function handleExportSheets() {
    if (!campaign?.id) return;
    try {
      const res = await exportSheets.mutateAsync(campaign.id);
      setLastExport(res);
      toast.success(`Đã xuất ${res.ordersWritten} đơn lên Google Sheet`, {
        duration: 10_000,
        action: {
          label: "Mở sheet",
          onClick: () => window.open(res.spreadsheetUrl, "_blank", "noopener,noreferrer"),
        },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-foreground">Tổng kết</h1>
          <p className="text-sm font-semibold text-muted-foreground">{campaign?.name}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportSheets}
            disabled={!campaign?.id || exportSheets.isPending}
            className="border-primary/40 text-primary hover:bg-pink"
          >
            {exportSheets.isPending ? <Loader2Icon className="animate-spin" /> : <FileSpreadsheetIcon />}
            {exportSheets.isPending ? "Đang xuất..." : "Xuất Google Sheet"}
          </Button>
          {campaign?.id && (
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>
                {syncStatus?.syncedAt
                  ? `Sheet tự đồng bộ · lần cuối ${formatSyncHour(syncStatus.syncedAt)}`
                  : "Sheet tự đồng bộ · đang chờ đồng bộ"}
              </span>
              {syncStatus?.spreadsheetUrl && (
                <a
                  href={syncStatus.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-bold text-primary hover:underline"
                >
                  Mở sheet
                  <ExternalLinkIcon className="size-3" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {lastExport && (
        <Card className="flex items-center justify-between gap-3 border-success/40 bg-success/10 px-3.5 py-2.5 text-xs font-semibold text-foreground">
          <span>
            Đã cập nhật {lastExport.ordersWritten} đơn & {lastExport.batchesWritten} lần nhập kho
          </span>
          <a
            href={lastExport.spreadsheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-bold text-primary hover:underline"
          >
            Mở sheet
            <ExternalLinkIcon className="size-3.5" />
          </a>
        </Card>
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo nơi nhận">
        {WHERE_FILTERS.map((w) => (
          <button
            key={w.value}
            type="button"
            onClick={() => setWhere(w.value)}
            aria-pressed={where === w.value}
            className={cn(
              "rounded-full border-2 px-3 py-1 text-xs font-bold",
              where === w.value ? "border-plum bg-plum text-white" : "border-border bg-card text-foreground",
            )}
          >
            {w.label}
          </button>
        ))}
      </div>
      <p className="text-xs font-medium text-muted-foreground">Chỉ gồm đơn đã xác nhận trong đợt đang chọn, không gồm đơn huỷ.</p>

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
            <p className="font-bold text-foreground">Thu tiền</p>
            <Row label="Đã thu tiền mặt" value={formatVnd(data.paidCash)} />
            <Row label="Đã thu chuyển khoản" value={formatVnd(data.paidTransfer)} />
            <Row label={`Chưa thu (${data.unpaidCount} đơn)`} value={formatVnd(data.unpaid)} className="font-bold text-destructive" />
          </Card>

          <Card className="flex flex-col gap-2 p-4 text-sm">
            <p className="font-bold text-foreground">Tiến độ</p>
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
    <Card className={cn("flex flex-col gap-1 p-4", highlight && "border-2 border-primary/50 bg-pink")}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className={cn("font-display text-xl font-extrabold text-foreground tabular-nums", highlight && "text-primary")}>{value}</p>
      {sub && <p className="text-xs font-medium text-muted-foreground">{sub}</p>}
    </Card>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between text-foreground", className)}>
      <span className="font-medium">{label}</span>
      <span className="font-bold tabular-nums">{value}</span>
    </div>
  );
}
