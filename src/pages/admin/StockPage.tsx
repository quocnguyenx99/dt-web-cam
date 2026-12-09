import { format } from "date-fns";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  Loader2Icon,
  PackagePlusIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { ProductKind } from "@shared/constants";
import { normalizeName } from "@shared/normalize";
import type { RestockBatch, StockRow } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { type PickableProduct, VariantProductPicker } from "@/components/variant-product-picker";
import { errorMessage } from "@/lib/api";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatDate, formatVariantChip } from "@/lib/format";
import { useCreateRestockBatch, useDeleteRestockBatch, useExportExcel, useStock, useUpdateRestockBatch } from "@/lib/queries";
import { cn } from "@/lib/utils";

const KIND_RANK: Record<ProductKind, number> = { pack: 0, box: 1, merch: 2 };

interface StockGroup {
  name: string;
  imageKey: string | null;
  kind: ProductKind;
  variants: StockRow[];
  totalNeed: number;
  totalBought: number;
  totalMissing: number;
}

function toDateInputValue(ms: number): string {
  return format(new Date(ms), "yyyy-MM-dd");
}

function fromDateInputValue(dateStr: string, baseMs: number): number {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return baseMs;
  const d = new Date(baseMs);
  d.setFullYear(parts[0], parts[1] - 1, parts[2]);
  return d.getTime();
}

export default function StockPage() {
  const { campaign } = useCurrentCampaign();
  const stock = useStock(campaign?.id);
  const deleteBatch = useDeleteRestockBatch();
  const exportExcel = useExportExcel();

  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [dialogState, setDialogState] = useState<{ open: boolean; batch: RestockBatch | null }>({ open: false, batch: null });
  const [deletingBatch, setDeletingBatch] = useState<RestockBatch | null>(null);
  const [expandedBatchIds, setExpandedBatchIds] = useState<Set<number>>(() => new Set());

  const rows = stock.data?.rows ?? [];
  const batches = stock.data?.batches ?? [];
  const summary = stock.data?.summary ?? { activeOrderCount: 0, totalNeed: 0, totalMissing: 0 };
  const legacyMovedTotal = stock.data?.legacyMovedTotal ?? 0;

  const pickerProducts = useMemo<PickableProduct[]>(() => {
    const inBatch = new Set<number>();
    for (const i of dialogState.batch?.items ?? []) inBatch.add(i.productId);
    return rows
      .filter((r) => r.isActive || r.need > 0 || r.bought !== 0 || inBatch.has(r.productId))
      .map((r) => ({
        id: r.productId,
        name: r.name,
        kind: r.kind,
        collection: r.collection,
        variant: r.variant,
        imageKey: r.imageKey,
        isActive: r.isActive,
        soldOut: r.soldOut,
      }));
  }, [rows, dialogState.batch]);

  const groups = useMemo<StockGroup[]>(() => {
    const q = normalizeName(search);
    const filtered = rows.filter((r) => {
      if (onlyMissing && r.missing <= 0) return false;
      if (!onlyMissing && !r.isActive && r.need === 0 && r.bought === 0) return false;
      if (!q) return true;
      return normalizeName(`${r.name} ${r.variant ?? ""} ${r.collection ?? ""}`).includes(q);
    });

    const map = new Map<string, StockRow[]>();
    for (const r of filtered) {
      const list = map.get(r.name) ?? [];
      list.push(r);
      map.set(r.name, list);
    }

    return [...map.entries()]
      .map(([name, variants]) => ({
        name,
        imageKey: variants.find((v) => v.imageKey)?.imageKey ?? null,
        kind: variants[0].kind,
        variants,
        totalNeed: variants.reduce((s, v) => s + v.need, 0),
        totalBought: variants.reduce((s, v) => s + v.bought, 0),
        totalMissing: variants.reduce((s, v) => s + v.missing, 0),
      }))
      .sort((a, b) => {
        const aHasMissing = a.totalMissing > 0 ? 0 : 1;
        const bHasMissing = b.totalMissing > 0 ? 0 : 1;
        if (aHasMissing !== bHasMissing) return aHasMissing - bHasMissing;
        const aActive = a.totalNeed > 0 || a.totalBought > 0 ? 0 : 1;
        const bActive = b.totalNeed > 0 || b.totalBought > 0 ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        return (KIND_RANK[a.kind] ?? 2) - (KIND_RANK[b.kind] ?? 2);
      });
  }, [rows, search, onlyMissing]);

  const nextBatchNumber = useMemo(
    () => batches.reduce((max, b) => Math.max(max, b.batchNumber), 0) + 1,
    [batches],
  );

  function toggleBatch(id: number) {
    setExpandedBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleExportExcel() {
    if (!campaign?.id) return;
    try {
      const res = await exportExcel.mutateAsync(campaign.id);
      toast.success(`Đã tải ${res.filename} (${res.ordersCount} đơn)`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmDeleteBatch() {
    if (!deletingBatch) return;
    try {
      await deleteBatch.mutateAsync(deletingBatch.id);
      toast.success(`Đã xoá Lần ${deletingBatch.batchNumber}`);
      setDeletingBatch(null);
    } catch (err) {
      setDeletingBatch(null);
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-[#111111]">Kho</h1>
          <p className="text-sm font-medium text-muted-foreground">{campaign?.name}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            disabled={!campaign?.id || exportExcel.isPending}
            className="border-primary/40 text-primary hover:bg-pink"
          >
            {exportExcel.isPending ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
            {exportExcel.isPending ? "Đang xuất..." : "Xuất Excel"}
          </Button>
          <Button onClick={() => setDialogState({ open: true, batch: null })} disabled={!campaign}>
            <PlusIcon /> Nhập lần mới
          </Button>
        </div>
      </div>

      {/* 3 big summary tiles */}
      <section aria-label="Tổng quan kho" className="grid grid-cols-3 gap-2">
        <SummaryTile label="Tổng số đơn" value={summary.activeOrderCount} tone="neutral" />
        <SummaryTile label="Tổng món cần mua" value={summary.totalNeed} tone="neutral" />
        <SummaryTile label="Còn thiếu" value={summary.totalMissing} tone={summary.totalMissing > 0 ? "missing" : "done"} />
      </section>

      {/* Lần nhập hàng */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#111111]">Lần nhập hàng ({batches.length})</h2>
          {legacyMovedTotal > 0 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-[#92400e]">
              Nhập trước đây: {legacyMovedTotal}
            </span>
          )}
        </div>

        {stock.isPending || !campaign ? (
          <Skeleton className="h-20 rounded-2xl" />
        ) : !batches.length ? (
          <Card className="flex items-center justify-between gap-3 border-dashed bg-card/70 p-3.5">
            <div className="flex items-center gap-2.5 text-sm font-medium text-muted-foreground">
              <PackagePlusIcon className="size-5 shrink-0 text-primary" />
              <span>Chưa có lần nhập hàng nào.</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => setDialogState({ open: true, batch: null })}>
              <PlusIcon /> Nhập lần 1
            </Button>
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {batches.map((batch) => {
              const expanded = expandedBatchIds.has(batch.id);
              return (
                <Card key={batch.id} className="overflow-hidden">
                  <div className="flex items-center gap-2 p-3">
                    <button
                      type="button"
                      onClick={() => toggleBatch(batch.id)}
                      aria-expanded={expanded}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-pink text-[#111111]">
                        {expanded ? <ChevronUpIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-extrabold text-[#111111]">
                          Lần {batch.batchNumber} · {formatDate(batch.createdAt)} · {batch.itemCount} món · {batch.totalQuantity} SL
                        </p>
                        {batch.note && <p className="break-words text-xs font-medium text-muted-foreground">{batch.note}</p>}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Sửa Lần ${batch.batchNumber}`}
                        onClick={() => setDialogState({ open: true, batch })}
                      >
                        <PencilIcon className="size-4" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Xoá Lần ${batch.batchNumber}`}
                        className="text-[#b91c1c] hover:bg-red-50 hover:text-[#b91c1c]"
                        disabled={deleteBatch.isPending}
                        onClick={() => setDeletingBatch(batch)}
                      >
                        <Trash2Icon className="size-4" />
                      </Button>
                    </div>
                  </div>

                  {expanded && (
                    <ul className="divide-y border-t bg-muted/30 px-3 py-1">
                      {batch.items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                          <span className="min-w-0 flex-1 font-semibold text-[#111111]">
                            {item.name}
                            {item.variant ? (
                              <span className="ml-1.5 font-medium text-muted-foreground">{formatVariantChip(item.variant)}</span>
                            ) : null}
                          </span>
                          <span className="shrink-0 font-display text-sm font-extrabold text-[#111111] tabular-nums">× {item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Bảng / danh sách sản phẩm gộp theo tên */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#111111]">Số lượng theo sản phẩm</h2>
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-bold text-[#111111]">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={onlyMissing}
              onChange={(e) => setOnlyMissing(e.target.checked)}
            />
            Chỉ xem món còn thiếu
          </label>
        </div>

        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên sản phẩm hoặc phân loại…"
            aria-label="Tìm sản phẩm trong kho"
            className="pl-10 font-medium text-[#111111]"
          />
        </div>

        {stock.isPending || !campaign ? (
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
        ) : !groups.length ? (
          <p className="py-10 text-center text-sm font-medium text-muted-foreground">
            {onlyMissing ? "Không còn món nào thiếu hàng" : "Không có sản phẩm phù hợp"}
          </p>
        ) : (
          <div className={cn("flex flex-col gap-2.5 transition-opacity", stock.isPlaceholderData && "opacity-60")}>
            {groups.map((group) => (
              <ProductStockCard key={group.name} group={group} />
            ))}
          </div>
        )}
      </section>

      {campaign && (
        <RestockBatchDialog
          open={dialogState.open}
          batch={dialogState.batch}
          nextBatchNumber={nextBatchNumber}
          campaignId={campaign.id}
          products={pickerProducts}
          onClose={() => setDialogState({ open: false, batch: null })}
        />
      )}

      <ConfirmDialog
        open={deletingBatch !== null}
        onOpenChange={(open) => !open && setDeletingBatch(null)}
        title={`Xoá Lần ${deletingBatch?.batchNumber ?? ""}?`}
        description={`Lần nhập hàng ${deletingBatch?.totalQuantity ?? 0} món sẽ bị xoá vĩnh viễn và số lượng đã mua trong kho sẽ được tính lại.`}
        confirmLabel="Xoá lần nhập"
        pending={deleteBatch.isPending}
        onConfirm={confirmDeleteBatch}
      />
    </div>
  );
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone: "neutral" | "missing" | "done" }) {
  return (
    <Card
      className={cn(
        "flex flex-col justify-between gap-1 p-3",
        tone === "missing" && "border-red-300 bg-red-50/70",
        tone === "done" && "border-green-300 bg-green-50/70",
      )}
    >
      <p className="text-[11px] leading-tight font-bold text-[#111111] sm:text-xs">{label}</p>
      <p
        className={cn(
          "font-display text-2xl leading-none font-extrabold tabular-nums sm:text-3xl",
          tone === "missing" ? "text-[#b91c1c]" : tone === "done" ? "text-[#166534]" : "text-[#111111]",
        )}
      >
        {value}
      </p>
    </Card>
  );
}

function ProductStockCard({ group }: { group: StockGroup }) {
  const multi = group.variants.length > 1;
  return (
    <Card className={cn("overflow-hidden", group.totalMissing > 0 && "border-red-300")}>
      <div className="flex items-center gap-2.5 border-b bg-muted/25 px-3 py-2.5">
        <ProductImage imageKey={group.imageKey} name={group.name} className="size-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-snug font-extrabold text-[#111111]">{group.name}</h3>
        </div>
        {multi && (
          <div className="shrink-0 text-right text-xs font-bold tabular-nums">
            <span className="text-[#111111]">Cần {group.totalNeed}</span>
            <span className="mx-1 text-muted-foreground">·</span>
            <span className={group.totalMissing > 0 ? "text-[#b91c1c]" : "text-[#166534]"}>
              {group.totalMissing > 0 ? `Thiếu ${group.totalMissing}` : "Đủ"}
            </span>
          </div>
        )}
      </div>

      <div className="divide-y">
        {group.variants.map((r) => (
          <VariantStockRow key={r.productId} row={r} showVariantLabel={multi || !!r.variant} />
        ))}
      </div>
    </Card>
  );
}

function VariantStockRow({ row, showVariantLabel }: { row: StockRow; showVariantLabel: boolean }) {
  const isMissing = row.missing > 0;
  const isSurplus = row.surplus > 0;
  const isFulfilled = !isMissing && !isSurplus && (row.need > 0 || row.bought > 0);
  const variantText = row.variant ? formatVariantChip(row.variant) : "Mặc định";

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        {showVariantLabel && <p className="break-words text-xs font-bold text-[#111111]">{variantText}</p>}
        <div className={cn("flex flex-wrap items-center gap-1.5", showVariantLabel && "mt-1")}>
          {isMissing ? (
            <span className="inline-flex rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-[#b91c1c]">
              Thiếu {row.missing}
            </span>
          ) : isSurplus ? (
            <span className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-[#92400e]">
              Dư {row.surplus}
            </span>
          ) : isFulfilled ? (
            <span className="inline-flex rounded-full border border-green-300 bg-green-50 px-2 py-0.5 text-[11px] font-bold text-[#166534]">
              Đủ hàng
            </span>
          ) : (
            <span className="inline-flex rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-semibold text-[#111111]">
              Chưa có đơn
            </span>
          )}
        </div>
      </div>

      <dl className="grid shrink-0 grid-cols-3 gap-2.5 text-center sm:gap-4">
        <MetricCell label="Cần mua" value={row.need} />
        <MetricCell label="Đã mua" value={row.bought} />
        <MetricCell
          label="Còn thiếu"
          value={row.missing}
          valueClassName={isMissing ? "text-[#b91c1c]" : isSurplus ? "text-[#92400e]" : isFulfilled ? "text-[#166534]" : "text-[#111111]"}
        />
      </dl>
    </div>
  );
}

function MetricCell({ label, value, valueClassName }: { label: string; value: number; valueClassName?: string }) {
  return (
    <div className="min-w-12">
      <dd className={cn("font-display text-base leading-tight font-extrabold text-[#111111] tabular-nums", valueClassName)}>{value}</dd>
      <dt className="text-[10px] leading-tight font-semibold text-[#111111]">{label}</dt>
    </div>
  );
}

function RestockBatchDialog({
  open,
  batch,
  nextBatchNumber,
  campaignId,
  products,
  onClose,
}: {
  open: boolean;
  batch: RestockBatch | null;
  nextBatchNumber: number;
  campaignId: number;
  products: PickableProduct[];
  onClose: () => void;
}) {
  const createBatch = useCreateRestockBatch();
  const updateBatch = useUpdateRestockBatch();

  const [dateStr, setDateStr] = useState(() => toDateInputValue(Date.now()));
  const [note, setNote] = useState("");
  const [quantities, setQuantities] = useState<Map<number, number>>(() => new Map());

  useEffect(() => {
    if (!open) return;
    if (batch) {
      setDateStr(toDateInputValue(batch.createdAt));
      setNote(batch.note ?? "");
      const m = new Map<number, number>();
      for (const item of batch.items) m.set(item.productId, item.quantity);
      setQuantities(m);
    } else {
      setDateStr(toDateInputValue(Date.now()));
      setNote("");
      setQuantities(new Map());
    }
  }, [open, batch]);

  function handleQtyChange(p: PickableProduct, nextQty: number) {
    setQuantities((prev) => {
      const next = new Map(prev);
      if (nextQty <= 0) next.delete(p.id);
      else next.set(p.id, nextQty);
      return next;
    });
  }

  const selectedItems = useMemo(
    () =>
      [...quantities.entries()]
        .filter(([, qty]) => qty > 0)
        .map(([productId, quantity]) => ({ productId, quantity })),
    [quantities],
  );
  const totalQty = useMemo(() => selectedItems.reduce((s, i) => s + i.quantity, 0), [selectedItems]);
  const saving = createBatch.isPending || updateBatch.isPending;

  async function handleSave() {
    if (!selectedItems.length) {
      toast.error("Chọn ít nhất 1 món để nhập");
      return;
    }
    const baseMs = batch?.createdAt ?? Date.now();
    const createdAt = fromDateInputValue(dateStr, baseMs);
    try {
      if (batch) {
        await updateBatch.mutateAsync({
          id: batch.id,
          input: { note: note.trim() || null, createdAt, items: selectedItems },
        });
        toast.success(`Đã cập nhật Lần ${batch.batchNumber}`);
      } else {
        const created = await createBatch.mutateAsync({
          campaignId,
          note: note.trim() || null,
          createdAt,
          items: selectedItems,
        });
        toast.success(`Đã lưu Lần ${created.batchNumber} (${created.totalQuantity} món)`);
      }
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="admin-shell overflow-hidden p-4 sm:p-5">
        <DialogHeader>
          <DialogTitle className="text-lg font-extrabold text-[#111111]">
            {batch ? `Sửa Lần ${batch.batchNumber}` : `Nhập hàng Lần ${nextBatchNumber}`}
          </DialogTitle>
          <DialogDescription>Chọn phân loại và số lượng hàng đã mua trong lần nhập này.</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="grid gap-1">
            <Label htmlFor="batch-date" className="text-xs font-bold text-[#111111]">
              Ngày nhập
            </Label>
            <Input
              id="batch-date"
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="h-9 font-medium text-[#111111]"
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="batch-note" className="text-xs font-bold text-[#111111]">
              Ghi chú (tuỳ chọn)
            </Label>
            <Input
              id="batch-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              placeholder="Ví dụ: Quầy merch cổng B"
              className="h-9 font-medium text-[#111111]"
            />
          </div>
        </div>

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
          <VariantProductPicker
            products={products}
            quantities={quantities}
            onChangeQty={handleQtyChange}
            showPrice={false}
            showCollections
            maxQty={9999}
            searchPlaceholder="Tìm món để nhập…"
          />
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 border-t pt-3">
          <div className="text-xs font-bold text-[#111111]">
            Đã chọn <span className="text-primary tabular-nums">{selectedItems.length}</span> món ·{" "}
            <span className="text-primary tabular-nums">{totalQty}</span> SL
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Huỷ
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving || !selectedItems.length}>
              {saving && <Loader2Icon className="animate-spin" />}
              {batch ? "Lưu thay đổi" : `Lưu Lần ${nextBatchNumber}`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
