import { ArrowRightLeftIcon, HistoryIcon, MinusIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LOCATION_LABEL, STOCK_LOCATIONS, type StockLocation } from "@shared/constants";
import type { StockMove, StockRow } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/api";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatTime } from "@/lib/format";
import { useAddStockMove, useDeleteStockMove, useStock, useTransferStock } from "@/lib/queries";
import { cn } from "@/lib/utils";

const LOCATION_HINT: Record<StockLocation, string> = {
  warehouse: "Hàng để ở khách sạn, dùng cho đơn SG (tự lấy và ship).",
  concert: "Hàng mang tới concert, dùng cho đơn nhận tại concert trong ngày.",
};

const productLabel = (r: Pick<StockRow, "name" | "variant">) => (r.variant ? `${r.name} (${r.variant})` : r.name);

export default function StockPage() {
  const { campaign } = useCurrentCampaign();
  const stock = useStock(campaign?.id);
  const [location, setLocation] = useState<StockLocation>("warehouse");
  const [onlyToBuy, setOnlyToBuy] = useState(false);
  const [editing, setEditing] = useState<StockRow | null>(null);
  const add = useAddStockMove();
  const remove = useDeleteStockMove();

  const rows = stock.data?.rows ?? [];
  const toBuyByLoc = useMemo(() => {
    const sum = { warehouse: 0, concert: 0 };
    for (const r of rows) for (const l of STOCK_LOCATIONS) sum[l] += r.byLocation[l].toBuy;
    return sum;
  }, [rows]);
  const shown = rows.filter((r) => {
    const f = r.byLocation[location];
    if (onlyToBuy) return f.toBuy > 0;
    return r.isActive || f.need > 0 || f.bought !== 0 || f.pending > 0;
  });
  const nameOf = useMemo(() => new Map(rows.map((r) => [r.productId, productLabel(r)])), [rows]);

  async function quickAdd(row: StockRow, quantity: number) {
    if (!campaign) return;
    try {
      const move = await add.mutateAsync({ campaignId: campaign.id, productId: row.productId, location, quantity });
      toast.success(`${LOCATION_LABEL[location]}: +${quantity} ${productLabel(row)}`, {
        action: { label: "Hoàn tác", onClick: () => remove.mutateAsync(move.id).catch((e) => toast.error(errorMessage(e))) },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Số lượng</h1>
        <p className="text-sm text-muted-foreground">{campaign?.name}</p>
      </div>

      <Tabs value={location} onValueChange={(v) => setLocation(v as StockLocation)}>
        <TabsList>
          {STOCK_LOCATIONS.map((l) => (
            <TabsTrigger key={l} value={l}>
              {LOCATION_LABEL[l]}
              {toBuyByLoc[l] > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-white">{toBuyByLoc[l]}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-pink px-4 py-3">
        <div>
          <p className="text-sm text-accent-foreground">Cần mua thêm cho {location === "warehouse" ? "đơn SG" : "đơn concert"}</p>
          <p className="font-display text-3xl leading-none font-extrabold text-primary tabular-nums">{toBuyByLoc[location]} món</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={onlyToBuy} onChange={(e) => setOnlyToBuy(e.target.checked)} />
          Chỉ món cần mua
        </label>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">{LOCATION_HINT[location]} Chỉ tính đơn đã xác nhận, đơn chờ xác nhận hiện riêng.</p>

      {stock.isPending || !campaign ? (
        <Skeleton className="h-60" />
      ) : !shown.length ? (
        <p className="py-10 text-center text-muted-foreground">{onlyToBuy ? "Không còn món nào cần mua thêm" : "Đợt này chưa có món nào"}</p>
      ) : (
        <div className={cn("flex flex-col gap-2 transition-opacity", stock.isPlaceholderData && "opacity-60")}>
          {shown.map((r) => {
            const f = r.byLocation[location];
            return (
              <Card key={r.productId} className={cn("flex flex-col gap-3 p-3", f.toBuy > 0 && "border-2 border-primary/40")}>
                <div className="flex items-center gap-3">
                  <ProductImage imageKey={r.imageKey} name={r.name} className="size-12 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.name}</p>
                    {r.variant && <p className="truncate text-xs text-muted-foreground">{r.variant}</p>}
                  </div>
                  <div className="text-right">
                    {f.toBuy > 0 ? (
                      <>
                        <p className="font-display text-2xl leading-none font-extrabold text-primary tabular-nums">{f.toBuy}</p>
                        <p className="text-[11px] font-semibold text-primary">cần mua thêm</p>
                      </>
                    ) : (
                      <p className="rounded-full bg-mint px-2 py-0.5 text-xs font-semibold text-success">{f.surplus > 0 ? `Dư ${f.surplus}` : "Đủ"}</p>
                    )}
                  </div>
                </div>
                <dl className="grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-2 text-center">
                  <Figure label="Cần" value={f.need} />
                  <Figure label="Đã mua" value={f.bought} />
                  <Figure label={location === "concert" ? "Còn phải trả" : "Chưa giao"} value={f.remaining} />
                  <Figure label="Chờ XN" value={f.pending} muted />
                </dl>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => quickAdd(r, 1)} disabled={add.isPending}>
                    <PlusIcon /> 1
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => quickAdd(r, 5)} disabled={add.isPending}>
                    <PlusIcon /> 5
                  </Button>
                  {f.toBuy > 1 && (
                    <Button size="sm" variant="outline" onClick={() => quickAdd(r, f.toBuy)} disabled={add.isPending}>
                      <PlusIcon /> {f.toBuy} (đủ)
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(r)}>
                    Khác…
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {!!stock.data?.moves.length && (
        <MoveHistory moves={stock.data.moves} nameOf={nameOf} onUndo={(id) => remove.mutateAsync(id).then(() => toast("Đã hoàn tác"), (e) => toast.error(errorMessage(e)))} />
      )}

      {campaign && <StockDialog campaignId={campaign.id} row={editing} location={location} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Figure({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <div>
      <dd className={cn("font-display text-lg leading-tight font-bold tabular-nums", muted && "text-muted-foreground")}>{value}</dd>
      <dt className="text-[11px] leading-tight text-muted-foreground">{label}</dt>
    </div>
  );
}

function MoveHistory({ moves, nameOf, onUndo }: { moves: StockMove[]; nameOf: Map<number, string>; onUndo: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  // Chuyển hàng = 2 dòng cùng groupId, chỉ hiện 1 dòng
  const list = moves.filter((m, i) => !m.groupId || moves.findIndex((x) => x.groupId === m.groupId) === i);
  return (
    <section className="flex flex-col gap-2">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-fit items-center gap-2 text-sm font-semibold text-muted-foreground">
        <HistoryIcon className="size-4" /> Lịch sử nhập hàng ({list.length})
      </button>
      {open && (
        <Card className="divide-y">
          {list.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate">
                  {m.kind === "transfer" ? (
                    <>
                      Chuyển {Math.abs(m.quantity)} {nameOf.get(m.productId)}: {LOCATION_LABEL[m.quantity < 0 ? m.location : otherLocation(m.location)]} sang{" "}
                      {LOCATION_LABEL[m.quantity < 0 ? otherLocation(m.location) : m.location]}
                    </>
                  ) : (
                    <>
                      {m.quantity > 0 ? "+" : ""}
                      {m.quantity} {nameOf.get(m.productId)} ({LOCATION_LABEL[m.location]})
                    </>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatTime(m.createdAt)}
                  {m.actor ? `, ${m.actor}` : ""}
                  {m.note ? `, ${m.note}` : ""}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onUndo(m.id)} aria-label="Hoàn tác lần nhập này">
                <Undo2Icon />
              </Button>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}

const otherLocation = (l: StockLocation): StockLocation => (l === "warehouse" ? "concert" : "warehouse");

type Mode = "add" | "remove" | "transfer";

function StockDialog({ campaignId, row, location, onClose }: { campaignId: number; row: StockRow | null; location: StockLocation; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("add");
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const add = useAddStockMove();
  const transfer = useTransferStock();
  const other = otherLocation(location);

  async function submit() {
    if (!row || qty < 1) return;
    try {
      if (mode === "transfer") {
        await transfer.mutateAsync({ campaignId, productId: row.productId, from: location, quantity: qty });
        toast.success(`Đã chuyển ${qty} ${productLabel(row)} sang ${LOCATION_LABEL[other]}`);
      } else {
        await add.mutateAsync({ campaignId, productId: row.productId, location, quantity: mode === "add" ? qty : -qty, note });
        toast.success(`${LOCATION_LABEL[location]}: ${mode === "add" ? "+" : "−"}${qty} ${productLabel(row)}`);
      }
      setQty(1);
      setNote("");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const MODES: { value: Mode; label: string; icon: typeof PlusIcon }[] = [
    { value: "add", label: "Nhập thêm", icon: PlusIcon },
    { value: "remove", label: "Bớt", icon: MinusIcon },
    { value: "transfer", label: `Chuyển sang ${LOCATION_LABEL[other]}`, icon: ArrowRightLeftIcon },
  ];

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{row ? productLabel(row) : ""}</DialogTitle>
          <DialogDescription>
            {LOCATION_LABEL[location]}: đã mua {row?.byLocation[location].bought ?? 0}, cần {row?.byLocation[location].need ?? 0}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Thao tác">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => setMode(m.value)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-semibold",
                mode === m.value ? "border-primary bg-pink text-accent-foreground" : "bg-card",
              )}
            >
              <m.icon className="size-4" /> {m.label}
            </button>
          ))}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="stock-qty">Số lượng</Label>
          <Input id="stock-qty" type="number" inputMode="numeric" min={1} max={999} value={qty} onChange={(e) => setQty(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
        </div>
        {mode !== "transfer" && (
          <div className="grid gap-1.5">
            <Label htmlFor="stock-note">Ghi chú (không bắt buộc)</Label>
            <Input id="stock-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={mode === "remove" ? "Ví dụ: hàng lỗi" : "Ví dụ: mua ở quầy B"} />
          </div>
        )}
        <DialogFooter>
          <Button onClick={submit} disabled={qty < 1 || add.isPending || transfer.isPending}>
            {mode === "add" ? `Nhập ${qty}` : mode === "remove" ? `Bớt ${qty}` : `Chuyển ${qty}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
