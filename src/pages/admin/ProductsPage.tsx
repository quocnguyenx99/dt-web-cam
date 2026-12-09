import { PackageIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { PRODUCT_KIND_LABEL } from "@shared/constants";
import { normalizeName } from "@shared/normalize";
import type { Product } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { ProductFormDialog } from "@/components/product-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatVnd } from "@/lib/format";
import { useProducts } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function ProductsPage() {
  const { campaign } = useCurrentCampaign();
  const { data, isPending } = useProducts(campaign?.id);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const [open, setOpen] = useState(false);

  const q = normalizeName(search);
  const shown = (data ?? []).filter((p) => !q || normalizeName(`${p.name} ${p.variant ?? ""} ${p.collection ?? ""}`).includes(q));
  const groups = new Map<string, Product[]>();
  for (const p of shown) {
    const key = p.collection ?? "Chưa phân bộ";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  function openForm(p: Product | null) {
    setEditing(p);
    setOpen(true);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-foreground">Sản phẩm ({data?.length ?? 0})</h1>
          <p className="break-words text-sm font-semibold text-muted-foreground">{campaign?.name}</p>
        </div>
        <Button onClick={() => openForm(null)}>
          <PlusIcon /> Thêm
        </Button>
      </div>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm sản phẩm…" className="pl-9" />
      </div>

      {isPending || !campaign ? (
        <Skeleton className="h-60" />
      ) : !data?.length ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
          <PackageIcon className="size-10 opacity-40" />
          <p className="font-medium">Đợt này chưa có món. Thêm món để khách chọn khi đặt hàng.</p>
        </div>
      ) : (
        [...groups].map(([group, items]) => (
          <section key={group} className="flex flex-col gap-2">
            <h2 className="text-sm font-bold text-foreground">{group}</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openForm(p)}
                  className={cn("flex flex-col overflow-hidden rounded-xl border bg-card text-left", (!p.isActive || p.soldOut) && "opacity-65")}
                >
                  <ProductImage imageKey={p.imageKey} name={p.name} className="aspect-square w-full rounded-none" />
                  <div className="flex flex-1 flex-col gap-0.5 p-1.5">
                    <p className="break-words whitespace-pre-line text-xs leading-tight font-bold text-foreground">{p.name}</p>
                    {p.variant && <p className="break-words text-[11px] font-medium text-muted-foreground">{p.variant}</p>}
                    <p className="mt-auto text-xs font-extrabold text-primary tabular-nums">{formatVnd(p.price)}</p>
                    <div className="flex flex-wrap gap-1">
                      {p.kind !== "merch" && <Badge variant="place">{PRODUCT_KIND_LABEL[p.kind]}</Badge>}
                      {!p.isActive && <Badge variant="cancelled">Ẩn trên web</Badge>}
                      {p.soldOut && <Badge variant="soldOut">Sold out</Badge>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      <ProductFormDialog open={open} onOpenChange={setOpen} product={editing} />
    </div>
  );
}
