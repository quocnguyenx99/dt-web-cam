import { MinusIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { ProductKind } from "@shared/constants";
import { normalizeName } from "@shared/normalize";
import type { Product } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { ProductFormDialog } from "@/components/product-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVariantChip, formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PickableProduct {
  id: number;
  name: string;
  kind: ProductKind;
  collection: string | null;
  variant: string | null;
  price?: number;
  imageKey: string | null;
  isActive?: boolean;
  soldOut?: boolean;
}

interface ProductGroup<T extends PickableProduct> {
  name: string;
  variants: T[];
}

interface VariantProductPickerProps<T extends PickableProduct> {
  products: T[];
  isPending?: boolean;
  quantities: Map<number, number>;
  onChangeQty: (product: T, nextQty: number) => void;
  /** Hiện giá bán trên card (tắt khi dùng trong Kho) */
  showPrice?: boolean;
  /** Hiện bộ lọc Bộ / Concept */
  showCollections?: boolean;
  /** Cho phép tạo SP mới ngay trong picker (OrderFormPage) */
  allowCreateProduct?: boolean;
  onProductCreated?: (product: Product) => void;
  maxQty?: number;
  searchPlaceholder?: string;
  emptyText?: string;
}

const KIND_RANK: Record<ProductKind, number> = { pack: 0, box: 1, merch: 2 };

export function VariantProductPicker<T extends PickableProduct>({
  products,
  isPending = false,
  quantities,
  onChangeQty,
  showPrice = true,
  showCollections = true,
  allowCreateProduct = false,
  onProductCreated,
  maxQty = 999,
  searchPlaceholder = "Tìm sản phẩm…",
  emptyText = "Không có sản phẩm phù hợp",
}: VariantProductPickerProps<T>) {
  const [search, setSearch] = useState("");
  const [collection, setCollection] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const collections = useMemo(
    () => [...new Set(products.map((p) => p.collection).filter(Boolean))] as string[],
    [products],
  );

  const groups = useMemo(() => {
    const q = normalizeName(search);
    const filtered = products.filter(
      (p) =>
        (!collection || p.collection === collection) &&
        (!q || normalizeName(`${p.name} ${p.variant ?? ""} ${p.collection ?? ""}`).includes(q)),
    );

    const map = new Map<string, T[]>();
    for (const p of filtered) {
      const list = map.get(p.name) ?? [];
      list.push(p);
      map.set(p.name, list);
    }

    const result: ProductGroup<T>[] = [...map.entries()]
      .map(([name, variants]) => {
        const sortedVariants = [...variants].sort((a, b) => Number(a.isActive === false) - Number(b.isActive === false));
        return { name, variants: sortedVariants };
      })
      .sort((a, b) => {
        const aHidden = a.variants.every((v) => v.isActive === false) ? 1 : 0;
        const bHidden = b.variants.every((v) => v.isActive === false) ? 1 : 0;
        if (aHidden !== bHidden) return aHidden - bHidden;
        return (KIND_RANK[a.variants[0].kind] ?? 2) - (KIND_RANK[b.variants[0].kind] ?? 2);
      });
    return result;
  }, [products, collection, search]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="pl-9 font-medium text-[#111111]"
          />
        </div>
        {allowCreateProduct && (
          <Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)} className="shrink-0 font-bold">
            <PlusIcon className="size-4" /> SP mới
          </Button>
        )}
      </div>

      {showCollections && collections.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {[null, ...collections].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              onClick={() => setCollection(c)}
              className={cn(
                "rounded-full border-2 px-3 py-1 text-xs font-bold transition",
                collection === c
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-[#111111] hover:bg-muted/50",
              )}
            >
              {c ?? "Tất cả"}
            </button>
          ))}
        </div>
      )}

      {isPending ? (
        <div className="flex flex-col gap-2.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : groups.length ? (
        <div className="flex flex-col gap-2.5">
          {groups.map((g) => (
            <VariantGroupCard
              key={g.name}
              group={g}
              quantities={quantities}
              onChangeQty={onChangeQty}
              showPrice={showPrice}
              maxQty={maxQty}
            />
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm font-medium text-muted-foreground">{emptyText}</p>
      )}

      {allowCreateProduct && (
        <ProductFormDialog
          open={creating}
          onOpenChange={setCreating}
          onSaved={(saved) => onProductCreated?.(saved)}
        />
      )}
    </div>
  );
}

function VariantGroupCard<T extends PickableProduct>({
  group,
  quantities,
  onChangeQty,
  showPrice,
  maxQty,
}: {
  group: ProductGroup<T>;
  quantities: Map<number, number>;
  onChangeQty: (product: T, nextQty: number) => void;
  showPrice: boolean;
  maxQty: number;
}) {
  const { name, variants } = group;
  const multi = variants.length > 1;

  const [selectedId, setSelectedId] = useState<number>(
    () => variants.find((v) => (quantities.get(v.id) ?? 0) > 0)?.id ?? variants[0].id,
  );

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const totalQty = variants.reduce((sum, v) => sum + (quantities.get(v.id) ?? 0), 0);
  const selectedQty = quantities.get(selected.id) ?? 0;
  const selectedLabel = formatVariantChip(selected.variant);

  return (
    <article
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl border bg-card px-3 py-2.5 transition-colors",
        totalQty > 0 ? "border-2 border-primary" : "border-border",
      )}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <ProductImage imageKey={selected.imageKey} name={name} className="size-10 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="font-sans text-sm leading-snug font-bold text-[#111111]">{name}</h3>
              {selected.isActive === false && (
                <Badge variant="cancelled" className="px-1.5 py-0 text-[10px] font-bold">
                  Ẩn trên web
                </Badge>
              )}
              {selected.soldOut && (
                <Badge variant="soldOut" className="border-[#c9a3b2] bg-white px-1.5 py-0 text-[10px] font-bold text-[#111111]">
                  Sold out
                </Badge>
              )}
            </div>
            {!multi && selectedLabel && <p className="truncate text-xs font-medium text-muted-foreground">{selectedLabel}</p>}
            {showPrice && selected.price !== undefined && (
              <p className="mt-0.5 font-display text-sm leading-tight font-extrabold text-primary tabular-nums">
                {formatVnd(selected.price)}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0">
          <Stepper
            qty={selectedQty}
            maxQty={maxQty}
            label={`${name}${selectedLabel ? ` ${selectedLabel}` : ""}`}
            onChange={(n) => onChangeQty(selected, n)}
          />
        </div>
      </div>

      {multi && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Phân loại ${name}`}>
          {variants.map((v) => {
            const vQty = quantities.get(v.id) ?? 0;
            const isSelected = v.id === selected.id;
            const label = formatVariantChip(v.variant) || "Mặc định";
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedId(v.id)}
                className={cn(
                  "inline-flex min-h-8 items-center rounded-full border-2 px-2.5 py-1 text-xs font-semibold transition",
                  isSelected
                    ? "border-primary bg-pink font-bold text-[#111111]"
                    : vQty > 0
                      ? "border-primary/55 bg-accent/70 font-bold text-[#111111]"
                      : "border-[#c8b3ba] bg-background font-semibold text-[#111111] hover:bg-muted/60",
                )}
              >
                <span>{label}</span>
                {v.isActive === false && <span className="ml-1 text-[10px] font-medium text-muted-foreground">· Ẩn trên web</span>}
                {v.soldOut && <span className="ml-1 text-[10px] font-medium text-muted-foreground">· Sold out</span>}
                {vQty > 0 && (
                  <span className="ml-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground tabular-nums">
                    {vQty}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}

function Stepper({
  qty,
  maxQty,
  label,
  onChange,
}: {
  qty: number;
  maxQty: number;
  label: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        disabled={qty <= 0}
        onClick={() => onChange(Math.max(0, qty - 1))}
        aria-label={`Giảm số lượng ${label}`}
        className="flex size-9 items-center justify-center rounded-xl border border-border bg-muted text-[#111111] transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
      >
        <MinusIcon className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={maxQty}
        value={qty}
        aria-label={`Số lượng ${label}`}
        onChange={(e) => {
          const parsed = Math.floor(Number(e.target.value));
          if (!Number.isFinite(parsed) || parsed <= 0) onChange(0);
          else onChange(Math.min(maxQty, parsed));
        }}
        className="h-9 w-11 [appearance:textfield] rounded-xl border border-input bg-card text-center font-display text-sm font-extrabold text-[#111111] tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        disabled={qty >= maxQty}
        onClick={() => onChange(Math.min(maxQty, qty + 1))}
        aria-label={`Tăng số lượng ${label}`}
        className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <PlusIcon className="size-4" />
      </button>
    </div>
  );
}
