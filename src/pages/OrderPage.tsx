import { useMutation } from "@tanstack/react-query";
import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, SearchIcon, ShoppingBagIcon, SparklesIcon, StoreIcon, TicketIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import type { PublicFulfillment, ProductKind } from "@shared/constants";
import {
  getAvailablePublicFulfillments,
  getExpiredFulfillmentMessage,
  isFulfillmentAvailable,
  PUBLIC_FULFILLMENT_OPTIONS,
} from "@shared/fulfillment";
import { normalizeName } from "@shared/normalize";
import { calcTotals } from "@shared/pricing";
import { EMPTY_PURCHASE_USAGE, evaluatePurchaseRules, usageFromPublicQuota } from "@shared/purchase-rules";
import type { PublicOrderInput } from "@shared/schemas";
import type { PublicOrderCreated, PublicProduct } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { PublicShell } from "@/components/public/public-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { billPath, rememberOrder, usePublicCampaigns, usePublicProducts, usePublicPurchaseUsage, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

type Cart = Record<number, number>;

interface ProductGroup {
  name: string;
  variants: PublicProduct[];
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function formatVariantChip(variant: string | null): string {
  if (!variant) return "";
  const sizeOnly = variant.match(/^Size\s+(.+)$/i);
  if (sizeOnly) return `(${sizeOnly[1].trim()})`;
  const colorAndSize = variant.match(/^(.+?),\s*Size\s+(.+)$/i);
  if (colorAndSize) return `${colorAndSize[1].trim()} (${colorAndSize[2].trim()})`;
  return variant;
}

/** Chuẩn hoá plain text rule mua hàng từ cài đặt admin để render gọn trong khung thỏ hồng. */
function parsePurchaseRules(raw: string | null | undefined): { heading: string; bullets: string[] } | null {
  if (!raw) return null;
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return null;

  const firstNormalized = lines[0].replace(/^[^\p{L}\p{N}]+/gu, "").replace(/[:：]+$/, "").trim();
  const hasExplicitHeading = lines.length > 1 && /^rule mua hàng$/i.test(firstNormalized);
  const bodyLines = hasExplicitHeading ? lines.slice(1) : lines;
  const bullets = bodyLines.map((line) => line.replace(/^(?:[-*•])\s*/, "").trim()).filter(Boolean);
  if (!bullets.length) return null;

  return { heading: "Rule mua hàng", bullets };
}

const PUBLIC_FULFILLMENT_ICON: Record<PublicFulfillment, typeof TicketIcon> = {
  concert_day3: TicketIcon,
  concert_day4: TicketIcon,
  sg_pickup: StoreIcon,
};

/** Giỏ hàng giữ trong phiên, quay lại trang không bị mất. */
function useCart(campaignId: number | undefined) {
  const storageKey = `cart:${campaignId}`;
  const [cart, setCart] = useState<Cart>({});
  useEffect(() => {
    if (!campaignId) return;
    try {
      setCart(JSON.parse(sessionStorage.getItem(storageKey) ?? "{}"));
    } catch {
      setCart({});
    }
  }, [campaignId, storageKey]);
  const update = (next: Cart) => {
    setCart(next);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // không lưu được thì thôi
    }
  };
  return [cart, update] as const;
}

export default function OrderPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const campaigns = usePublicCampaigns();
  const shop = usePublicShop().data;
  const wanted = Number(params.get("dot")) || undefined;
  const campaign = campaigns.data?.find((c) => c.id === wanted) ?? campaigns.data?.find((c) => c.isOpen);
  const products = usePublicProducts(campaign?.isOpen ? campaign.id : undefined);
  const [cart, setCart] = useCart(campaign?.id);
  const [step, setStep] = useState<"pick" | "info">("pick");

  const lines = useMemo(
    () =>
      (products.data ?? [])
        .filter((p) => !p.soldOut && (cart[p.id] ?? 0) > 0)
        .map((p) => ({ product: p, quantity: cart[p.id], unitPrice: p.price })),
    [products.data, cart],
  );
  const totals = calcTotals(lines, "per_item", 0);
  const cartRuleCheck = useMemo(
    () =>
      evaluatePurchaseRules(
        EMPTY_PURCHASE_USAGE,
        lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, kind: l.product.kind })),
      ),
    [lines],
  );

  function setQty(id: number, qty: number) {
    const next = { ...cart };
    if (qty <= 0) delete next[id];
    else next[id] = Math.min(99, qty);
    setCart(next);
  }

  // Không trả về kết quả scrollTo: Chrome mới trả Promise, React sẽ coi là hàm dọn dẹp và báo lỗi
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  if (campaigns.isPending) {
    return (
      <PublicShell title="Đặt hàng">
        <Skeleton className="h-60" />
      </PublicShell>
    );
  }
  if (!campaign?.isOpen) {
    return (
      <PublicShell title="Đặt hàng">
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-pink text-[var(--profile-ink)]" aria-hidden="true">
            <ShoppingBagIcon className="size-7" />
          </span>
          <p className="font-display text-xl font-bold">Shop đã ngừng nhận đơn</p>
          <p className="text-[var(--reading-muted)]">Bạn vẫn có thể tra cứu đơn đã đặt.</p>
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/tra-cuu">Tra cứu đơn</Link>
          </Button>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell title="Đặt hàng" className="pb-40">
      {step === "pick" ? (
        <PickStep
          purchaseRules={shop?.purchaseRules ?? null}
          products={products.data}
          isPending={products.isPending}
          cart={cart}
          setQty={setQty}
        />
      ) : (
        <InfoStep
          campaignId={campaign.id}
          lines={lines}
          totals={totals}
          onBack={() => setStep("pick")}
          onPlaced={(res) => {
            rememberOrder({ ...res, createdAt: Date.now() });
            setCart({});
            navigate(billPath(res.code, res.accessKey), { replace: true, state: { justPlaced: true } });
          }}
        />
      )}

      {step === "pick" && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {!cartRuleCheck.ok && cartRuleCheck.message && (
            <div
              role="alert"
              className="mx-auto flex w-full max-w-md items-start gap-2 rounded-2xl border border-destructive/40 bg-[#fff5f5]/95 px-3.5 py-2.5 text-xs font-medium text-destructive shadow-md backdrop-blur"
            >
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{cartRuleCheck.message}</span>
            </div>
          )}
          <div className="mx-auto flex w-full max-w-md items-center gap-3 rounded-full bg-plum py-2 pr-2 pl-5 text-white shadow-xl">
            <div className="min-w-0 flex-1">
              <p className="text-xs opacity-90">
                {totals.quantity ? `${totals.quantity} món` : "Chưa chọn món"}
                {totals.discountAmount > 0 ? ` · Giảm ${formatVnd(totals.discountAmount)}` : ""}
              </p>
              <p className="font-display text-lg leading-tight font-bold tabular-nums">{formatVnd(totals.total)}</p>
            </div>
            <Button
              size="lg"
              disabled={!totals.quantity || !cartRuleCheck.ok}
              onClick={() => setStep("info")}
              className="min-h-11 bg-[var(--action-strong)] text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950] active:shadow-[0_1px_0_0_var(--action-edge)]"
            >
              Tiếp tục
            </Button>
          </div>
        </div>
      )}
    </PublicShell>
  );
}

function PickStep({
  purchaseRules,
  products,
  isPending,
  cart,
  setQty,
}: {
  purchaseRules: string | null;
  products: PublicProduct[] | undefined;
  isPending: boolean;
  cart: Cart;
  setQty: (id: number, qty: number) => void;
}) {
  const [search, setSearch] = useState("");
  const q = normalizeName(search);
  const parsedRules = useMemo(() => parsePurchaseRules(purchaseRules), [purchaseRules]);

  const groups = useMemo(() => {
    const map = new Map<string, PublicProduct[]>();
    for (const p of products ?? []) {
      const list = map.get(p.name) ?? [];
      list.push(p);
      map.set(p.name, list);
    }
    const kindRank: Record<ProductKind, number> = { pack: 0, box: 1, merch: 2 };
    const all: ProductGroup[] = [...map.entries()]
      .map(([name, variants]) => ({ name, variants }))
      .sort((a, b) => (kindRank[a.variants[0].kind] ?? 2) - (kindRank[b.variants[0].kind] ?? 2));
    if (!q) return all;
    return all.filter((g) =>
      g.variants.some((v) => normalizeName(`${v.name} ${v.variant ?? ""} ${v.collection ?? ""}`).includes(q)),
    );
  }, [products, q]);

  return (
    <>
      <div>
        <h1 className="font-display text-[25px] leading-[1.1] font-extrabold text-plum">Chọn món</h1>
      </div>

      {parsedRules && (
        <aside
          data-testid="purchase-rules"
          aria-labelledby="rules-heading"
          className="relative rounded-[20px] border border-[var(--rules-line)] bg-[var(--rules-surface)] px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="rules-heading" className="font-display text-[19px] leading-[1.1] font-extrabold text-plum">
              {parsedRules.heading}
            </h2>
            <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pink px-2.5 py-0.5 text-[11px] font-bold text-[var(--profile-ink)]">
              ✦ Lưu ý
            </span>
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-plum marker:text-[var(--action-strong)]">
            {parsedRules.bullets.map((line, idx) => (
              <li key={idx}>{line}</li>
            ))}
          </ul>
        </aside>
      )}

      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--reading-muted)]" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm món"
          className="h-11 pl-10 text-base md:text-base"
          aria-label="Tìm món"
        />
      </div>

      {isPending ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-[20px]" />
          ))}
        </div>
      ) : groups.length ? (
        <div className="flex flex-col gap-2.5">
          {groups.map((g) => (
            <ProductCard key={g.name} group={g} cart={cart} setQty={setQty} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-[var(--reading-muted)]">
          <span className="flex size-12 items-center justify-center rounded-full bg-lavender text-info" aria-hidden="true">
            <SparklesIcon className="size-6" />
          </span>
          <p>{products?.length ? "Không có món phù hợp" : "Shop chưa đăng món nào cho đợt này"}</p>
        </div>
      )}
    </>
  );
}

function ProductArt({ imageKey, kind, name }: { imageKey: string | null; kind: ProductKind; name: string }) {
  if (imageKey) {
    return <ProductImage imageKey={imageKey} name={name} className="size-[52px] shrink-0 rounded-[13px]" />;
  }
  if (kind === "pack") {
    return (
      <div className="grid size-[52px] shrink-0 place-items-center rounded-[13px] bg-lavender" aria-hidden="true">
        <svg width="40" height="40" viewBox="0 0 44 44" fill="none">
          <rect x="18" y="9" width="17" height="26" rx="3" transform="rotate(14 18 9)" fill="#fff0bf" stroke="#694487" strokeWidth="1.7" />
          <rect x="9" y="11" width="18" height="26" rx="3" transform="rotate(-11 9 11)" fill="#ffd6e3" stroke="#694487" strokeWidth="1.7" />
          <path d="M20 16l1.7 3.3L25 21l-3.3 1.7L20 26l-1.7-3.3L15 21l3.3-1.7L20 16Z" fill="#a8305b" />
        </svg>
      </div>
    );
  }
  if (kind === "box") {
    return (
      <div className="grid size-[52px] shrink-0 place-items-center rounded-[13px] bg-butter" aria-hidden="true">
        <svg width="40" height="40" viewBox="0 0 44 44" fill="none">
          <rect x="9" y="15" width="26" height="20" rx="4" fill="#ffd6e3" stroke="#694487" strokeWidth="1.7" />
          <path d="M7 15h30v5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-5Z" fill="#e6dcff" stroke="#694487" strokeWidth="1.7" />
          <path d="M22 15v20" stroke="#a8305b" strokeWidth="2" />
          <path d="M22 15c-3.5-4.5-8-3.5-7 0 1 2 4.5 1.5 7 0Zm0 0c3.5-4.5 8-3.5 7 0-1 2-4.5 1.5-7 0Z" fill="#a8305b" />
        </svg>
      </div>
    );
  }
  return <ProductImage imageKey={null} name={name} className="size-[52px] shrink-0 rounded-[13px]" />;
}

function ProductCard({
  group,
  cart,
  setQty,
}: {
  group: ProductGroup;
  cart: Cart;
  setQty: (id: number, qty: number) => void;
}) {
  const { name, variants } = group;
  const multi = variants.length > 1;
  const allSoldOut = variants.every((v) => v.soldOut);

  const [selectedId, setSelectedId] = useState<number>(
    () => variants.find((v) => !v.soldOut && (cart[v.id] ?? 0) > 0)?.id ?? variants.find((v) => !v.soldOut)?.id ?? variants[0].id,
  );
  const [pulsedChip, setPulsedChip] = useState<{ id: number; seq: number } | null>(null);

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const artKey = selected.imageKey ?? variants.find((v) => v.imageKey)?.imageKey ?? null;
  const totalQty = variants.reduce((sum, v) => sum + (v.soldOut ? 0 : (cart[v.id] ?? 0)), 0);
  const selectedQty = selected.soldOut ? 0 : (cart[selected.id] ?? 0);
  const selectedLabel = formatVariantChip(selected.variant);

  return (
    <article
      className={cn(
        "flex flex-col gap-2.5 rounded-[20px] border p-2.5 transition-colors",
        allSoldOut
          ? "border-border bg-[var(--sold-out-surface)]"
          : totalQty > 0
            ? "border-2 border-[var(--action-strong)] bg-card"
            : "border-border bg-card",
      )}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <ProductArt imageKey={artKey} kind={selected.kind} name={name} />

        <div className="min-w-[120px] flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className={cn("font-sans text-[13.5px] leading-[1.35] font-bold sm:text-[15px]", allSoldOut ? "text-[var(--sold-out-ink)]" : "text-plum")}>
              {name}
            </h3>
            {allSoldOut && (
              <Badge variant="soldOut" className="border-[#e8c6d2] bg-white text-[var(--profile-ink)]">
                Sold out
              </Badge>
            )}
          </div>
          {!multi && selectedLabel && <p className="text-xs text-[var(--reading-muted)]">{selectedLabel}</p>}
          <p className={cn("mt-0.5 font-display text-[17px] leading-tight font-extrabold tabular-nums", allSoldOut ? "text-[var(--sold-out-ink)]" : "text-[var(--action-strong)]")}>
            {formatVnd(selected.price)}
          </p>
        </div>

        <div className="ml-auto shrink-0">
          {selected.soldOut ? (
            !allSoldOut && (
              <Badge variant="soldOut" className="border-[#e8c6d2] bg-white text-[var(--profile-ink)]">
                Sold out
              </Badge>
            )
          ) : (
            <QuantityStepper
              qty={selectedQty}
              onChange={(n) => setQty(selected.id, n)}
              label={`${name}${selectedLabel ? ` ${selectedLabel}` : ""}`}
            />
          )}
        </div>
      </div>

      {multi && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Phân loại ${name}`}>
          {variants.map((v) => {
            const vQty = v.soldOut ? 0 : (cart[v.id] ?? 0);
            const isSelected = v.id === selected.id;
            const shouldPulse = pulsedChip?.id === v.id;
            const label = formatVariantChip(v.variant) || "Mặc định";
            return (
              <button
                key={shouldPulse ? `${v.id}-pulse-${pulsedChip.seq}` : v.id}
                type="button"
                disabled={v.soldOut}
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedId(v.id);
                  setPulsedChip((prev) => ({ id: v.id, seq: (prev?.seq ?? 0) + 1 }));
                }}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-full border-2 px-3 py-1 text-xs font-semibold transition",
                  shouldPulse && "chip-selected-pulse",
                  v.soldOut
                    ? "cursor-not-allowed border-border bg-[var(--sold-out-surface)] text-[var(--sold-out-ink)]"
                    : isSelected
                      ? "border-[var(--action-strong)] bg-pink text-[var(--profile-ink)]"
                      : vQty > 0
                        ? "border-[var(--action-strong)]/45 bg-accent/60 text-plum"
                        : "border-border bg-background text-plum hover:bg-muted/60",
                )}
              >
                <span>{label}</span>
                {v.soldOut ? (
                  <span className="ml-1 text-[11px] font-medium">· Sold out</span>
                ) : (
                  vQty > 0 && (
                    <span className="ml-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--action-strong)] px-1 text-[11px] font-bold text-white tabular-nums">
                      {vQty}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}

function QuantityStepper({ qty, onChange, label }: { qty: number; onChange: (n: number) => void; label: string }) {
  const [sparkleKey, setSparkleKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const sparkleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sparkleTimerRef.current !== null) window.clearTimeout(sparkleTimerRef.current);
    };
  }, []);

  function handleIncrement() {
    const next = Math.min(99, qty + 1);
    onChange(next);
    setAnnouncement(`Đã chọn ${next} ${label}.`);
    setSparkleKey((k) => k + 1);
    if (sparkleTimerRef.current !== null) window.clearTimeout(sparkleTimerRef.current);
    sparkleTimerRef.current = window.setTimeout(() => setSparkleKey(0), 460);
  }

  function handleDecrement() {
    const next = Math.max(0, qty - 1);
    onChange(next);
    setAnnouncement(next === 0 ? `Đã bỏ ${label}.` : `Còn ${next} ${label}.`);
  }

  return (
    <div className="relative flex items-center gap-1.5">
      <button
        type="button"
        disabled={qty <= 0}
        onClick={handleDecrement}
        className="flex size-11 items-center justify-center rounded-xl border border-border bg-muted text-plum transition hover:bg-accent disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-[var(--reading-muted)]/60"
        aria-label={`Giảm số lượng ${label}`}
      >
        <MinusIcon className="size-4" />
      </button>
      <span className="min-w-6 text-center font-display text-base font-bold text-plum tabular-nums">{qty}</span>
      <button
        type="button"
        disabled={qty >= 99}
        onClick={handleIncrement}
        className="flex size-11 items-center justify-center rounded-xl bg-[var(--action-strong)] text-white transition hover:bg-[#952950] active:scale-95 disabled:cursor-not-allowed disabled:bg-border disabled:text-[var(--reading-muted)]"
        aria-label={`Tăng số lượng ${label}`}
      >
        <PlusIcon className="size-4" />
      </button>
      {sparkleKey > 0 && (
        <span key={sparkleKey} aria-hidden="true" className="cart-sparkle absolute -top-3 right-2 text-sm text-[var(--action-strong)]">
          ✦
        </span>
      )}
      <output className="sr-only" aria-live="polite">
        {announcement}
      </output>
    </div>
  );
}

function InfoStep({
  campaignId,
  lines,
  totals,
  onBack,
  onPlaced,
}: {
  campaignId: number;
  lines: { product: PublicProduct; quantity: number; unitPrice: number }[];
  totals: ReturnType<typeof calcTotals>;
  onBack: () => void;
  onPlaced: (res: PublicOrderCreated) => void;
}) {
  const [socialName, setSocialName] = useState(() => readLocal("my-social-name") ?? "");
  const [debouncedName, setDebouncedName] = useState(() => (readLocal("my-social-name") ?? "").trim());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [fulfillment, setFulfillment] = useState<PublicFulfillment | null>(
    () => getAvailablePublicFulfillments(Date.now())[0]?.value ?? "sg_pickup",
  );
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const socialInputRef = useRef<HTMLInputElement>(null);
  const fulfillmentSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedName(socialName.trim()), 400);
    return () => clearTimeout(t);
  }, [socialName]);

  // Cập nhật thời gian VN trên load, khi quay lại tab (visibilitychange/focus) và mỗi 60 giây
  useEffect(() => {
    const refresh = () => setNowMs(Date.now());
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    const id = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(id);
    };
  }, []);

  // Nếu lựa chọn hiện tại vừa hết hạn → bỏ chọn và báo khách
  useEffect(() => {
    if (fulfillment && !isFulfillmentAvailable(fulfillment, nowMs)) {
      setExpiredNotice(getExpiredFulfillmentMessage(fulfillment));
      setFulfillment(null);
    }
  }, [fulfillment, nowMs]);

  const usageQuery = usePublicPurchaseUsage(campaignId, debouncedName);
  const existingUsage = useMemo(
    () => (usageQuery.data ? usageFromPublicQuota(usageQuery.data) : EMPTY_PURCHASE_USAGE),
    [usageQuery.data],
  );
  const hasUsedQuota =
    !!usageQuery.data &&
    (usageQuery.data.remainingQuantity < usageQuery.data.maxQuantity ||
      usageQuery.data.remainingValue < usageQuery.data.maxValue);
  const purchaseRuleCheck = useMemo(
    () =>
      evaluatePurchaseRules(
        existingUsage,
        lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, kind: l.product.kind })),
        socialName.trim() || undefined,
      ),
    [existingUsage, lines, socialName],
  );

  const place = useMutation({
    mutationFn: (input: PublicOrderInput) => api<PublicOrderCreated>("/api/public/orders", { method: "POST", json: input }),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const submitNow = Date.now();
    setNowMs(submitNow);

    const nextErrors: Record<string, string> = {};
    if (!normalizeName(socialName)) nextErrors.socialName = "Nhập tên Threads để shop nhận ra bạn";
    if (!fulfillment) {
      nextErrors.fulfillment = "Vui lòng chọn cách nhận hàng";
    } else if (!isFulfillmentAvailable(fulfillment, submitNow)) {
      const msg = getExpiredFulfillmentMessage(fulfillment);
      setFulfillment(null);
      setExpiredNotice(msg);
      nextErrors.fulfillment = msg;
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      if (nextErrors.socialName) {
        socialInputRef.current?.focus();
      } else if (nextErrors.fulfillment) {
        fulfillmentSectionRef.current?.querySelector<HTMLButtonElement>("button[role='radio']")?.focus();
      }
      return;
    }

    if (!purchaseRuleCheck.ok) {
      toast.error(purchaseRuleCheck.message ?? "Đơn hàng vượt giới hạn mua");
      return;
    }

    try {
      localStorage.setItem("my-social-name", socialName.trim());
    } catch {
      // bỏ qua
    }
    try {
      const res = await place.mutateAsync({
        campaignId,
        socialName,
        platform: "threads",
        items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        fulfillment: fulfillment!,
        customerNote: note,
        website,
      });
      onPlaced(res);
    } catch (err) {
      const fields = err instanceof ApiError ? (err.data as { fields?: Record<string, string> } | null)?.fields : undefined;
      if (fields) setErrors(fields);
      toast.error(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" size="icon" onClick={onBack} aria-label="Quay lại chọn món" className="-ml-1 size-11">
          <ArrowLeftIcon />
        </Button>
        <h1 className="font-display text-[23px] leading-[1.1] font-extrabold text-plum">Thông tin nhận hàng</h1>
      </div>

      <section className="flex flex-col gap-2 rounded-3xl border border-border bg-card p-3.5">
        <figure data-slot="threads-example" className="overflow-hidden rounded-[14px] bg-[#0e0e0e]">
          <img
            src="/brand/threads-name-example.png"
            alt="Ví dụ trên Threads: tên Threads raspberrycardinal được đóng khung đỏ nằm ngay dưới tên hiển thị Nirvana."
            width={1080}
            height={214}
            className="block h-auto w-full"
          />
        </figure>
        <div className="grid gap-1.5">
          <Label htmlFor="social" className="text-[13px] font-bold text-plum">
            Nhập tên Threads của bạn
          </Label>
          <Input
            ref={socialInputRef}
            id="social"
            value={socialName}
            onChange={(e) => {
              setSocialName(e.target.value);
              if (errors.socialName) {
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.socialName;
                  return next;
                });
              }
            }}
            autoComplete="nickname"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={100}
            aria-invalid={!!errors.socialName}
            aria-describedby={errors.socialName ? "social-help social-error" : "social-help"}
            placeholder="@tenthreads"
            className="h-11 rounded-xl border-[#a48191] text-base md:text-base"
          />
          {errors.socialName && (
            <p id="social-error" className="text-sm font-medium text-destructive" role="alert">
              {errors.socialName}
            </p>
          )}
        </div>
        <p id="social-help" className="text-xs leading-relaxed text-[var(--reading-muted)]">
          Nhớ nhập đúng tên Threads bạn dùng nhắn tin với shop để shop tìm được đơn.
        </p>

        {debouncedName && usageQuery.data && hasUsedQuota && (
          <div className="mt-1 rounded-2xl bg-muted/70 px-3 py-2 text-xs text-foreground">
            Tài khoản này đã đặt{" "}
            <b className="tabular-nums">
              {existingUsage.quantity}/{usageQuery.data.maxQuantity} món
            </b>{" "}
            — còn đặt được{" "}
            <b className="tabular-nums">{usageQuery.data.remainingQuantity} món</b> (tối đa{" "}
            <b className="tabular-nums">{formatVnd(usageQuery.data.remainingValue)}</b>/{formatVnd(usageQuery.data.maxValue)}
            {existingUsage.hasBox ? ", rule Box thẻ" : ""}).
          </div>
        )}

        {!purchaseRuleCheck.ok && purchaseRuleCheck.message && (
          <div role="alert" className="mt-1 flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{purchaseRuleCheck.message}</span>
          </div>
        )}
      </section>

      <section ref={fulfillmentSectionRef} className="flex flex-col gap-2" role="radiogroup" aria-label="Cách nhận hàng">
        <h2 className="font-display text-lg font-bold">Bạn nhận hàng thế nào?</h2>
        {expiredNotice && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-warning/50 bg-warning/10 px-3 py-2.5 text-xs font-medium text-foreground">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{expiredNotice}</span>
          </div>
        )}
        {PUBLIC_FULFILLMENT_OPTIONS.map((opt) => {
          const available = isFulfillmentAvailable(opt.value, nowMs);
          if (!available) return null;
          const Icon = PUBLIC_FULFILLMENT_ICON[opt.value];
          const active = fulfillment === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                setFulfillment(opt.value);
                setExpiredNotice(null);
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.fulfillment;
                  return next;
                });
              }}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-[20px] border-2 p-4 text-left transition-colors",
                active ? "border-[var(--action-strong)] bg-pink/60" : "border-border bg-card hover:bg-muted/30",
              )}
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", active ? "bg-[var(--action-strong)] text-white" : "bg-muted text-plum")}>
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block font-semibold text-plum">{opt.label}</span>
                <span className="block text-sm text-[var(--reading-muted)]">{opt.hint}</span>
              </span>
            </button>
          );
        })}
        {errors.fulfillment && (
          <p className="text-sm font-medium text-destructive" role="alert">
            {errors.fulfillment}
          </p>
        )}
      </section>

      <Field id="note" label="Ghi chú cho shop (không bắt buộc)">
        <Textarea
          id="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          className="text-base md:text-base"
          placeholder="Ví dụ: nhận giúp bạn mình, khung giờ tiện nhận…"
        />
      </Field>
      {/* Bẫy bot: người thật không thấy ô này */}
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <section className="rounded-[20px] border border-border bg-card p-4">
        <h2 className="mb-2 font-display text-lg font-bold">Đơn của bạn</h2>
        <ul className="flex flex-col gap-1.5 text-sm">
          {lines.map((l) => (
            <li key={l.product.id} className="flex justify-between gap-3">
              <span>
                {l.product.name}
                {l.product.variant ? ` (${l.product.variant})` : ""} × {l.quantity}
              </span>
              <span className="shrink-0 tabular-nums">{formatVnd(l.product.price * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 flex flex-col gap-1 border-t pt-3 text-sm">
          <div className="flex justify-between text-[var(--reading-muted)]">
            <dt>Tiền hàng ({totals.quantity} món)</dt>
            <dd className="tabular-nums">{formatVnd(totals.subtotal)}</dd>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex justify-between font-medium text-success">
              <dt>Khuyến mãi</dt>
              <dd className="tabular-nums">-{formatVnd(totals.discountAmount)}</dd>
            </div>
          )}
          <div className="mt-1 flex items-baseline justify-between">
            <dt className="font-display text-lg font-bold">Tổng cộng</dt>
            <dd className="font-display text-2xl font-extrabold text-[var(--action-strong)] tabular-nums">{formatVnd(totals.total)}</dd>
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-muted/70 px-3 py-2 text-center text-xs text-[var(--reading-muted)]">
          Thanh toán tiền mặt hoặc chuyển khoản trực tiếp khi nhận hàng.
        </p>
      </section>

      <Button
        type="submit"
        size="lg"
        disabled={place.isPending || !purchaseRuleCheck.ok}
        className="min-h-12 w-full rounded-2xl bg-[var(--action-strong)] text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950] active:shadow-[0_1px_0_0_var(--action-edge)]"
      >
        {place.isPending && <Loader2Icon className="animate-spin" />}
        Đặt hàng
      </Button>
      <p className="-mt-2 text-center text-sm text-[var(--reading-muted)]">
        Đặt xong bạn sẽ nhận bill. Gửi ảnh bill hoặc chụp màn hình vào inbox Threads để shop xác nhận.
      </p>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
