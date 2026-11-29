import { PlusIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { normalizeName } from "@shared/normalize";
import type { Product } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { ProductFormDialog } from "@/components/product-form-dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVnd } from "@/lib/format";
import { useProducts } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Lưới sản phẩm: chạm để thêm 1 vào giỏ. Lọc theo Bộ/Concept và tìm theo tên. */
export function ProductPicker({ campaignId, quantities, onAdd }: { campaignId: number; quantities: Map<number, number>; onAdd: (p: Product) => void }) {
  const { data, isPending } = useProducts(campaignId);
  const [search, setSearch] = useState("");
  const [collection, setCollection] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const active = useMemo(() => (data ?? []).filter((p) => p.isActive), [data]);
  const collections = useMemo(() => [...new Set(active.map((p) => p.collection).filter(Boolean))] as string[], [active]);
  const q = normalizeName(search);
  const shown = active.filter(
    (p) =>
      (!collection || p.collection === collection) &&
      (!q || normalizeName(`${p.name} ${p.variant ?? ""} ${p.collection ?? ""}`).includes(q)),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm sản phẩm…" className="pl-9" />
      </div>
      {collections.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {[null, ...collections].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              onClick={() => setCollection(c)}
              className={cn(
                "rounded-full border-2 px-3 py-1 text-xs font-bold",
                collection === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
              )}
            >
              {c ?? "Tất cả"}
            </button>
          ))}
        </div>
      )}

      {isPending ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[3/4]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-sm font-bold text-muted-foreground hover:bg-accent"
          >
            <PlusIcon className="size-6" />
            SP mới
          </button>
          {shown.map((p) => {
            const qty = quantities.get(p.id) ?? 0;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onAdd(p)}
                className={cn(
                  "relative flex flex-col overflow-hidden rounded-xl border bg-card text-left transition active:scale-95",
                  qty > 0 && "border-primary ring-2 ring-primary/30",
                )}
              >
                <ProductImage imageKey={p.imageKey} name={p.name} className="aspect-square w-full rounded-none" />
                <div className="flex flex-1 flex-col p-1.5">
                  <p className="line-clamp-2 text-xs leading-tight font-bold text-foreground">{p.name}</p>
                  {p.variant && <p className="truncate text-[11px] font-medium text-muted-foreground">{p.variant}</p>}
                  <p className="mt-auto pt-0.5 text-xs font-extrabold text-primary tabular-nums">{formatVnd(p.price)}</p>
                </div>
                {qty > 0 && (
                  <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow">
                    {qty}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {!isPending && !shown.length && <p className="text-center text-sm font-medium text-muted-foreground">Không có sản phẩm phù hợp</p>}

      <ProductFormDialog open={creating} onOpenChange={setCreating} onSaved={onAdd} />
    </div>
  );
}
