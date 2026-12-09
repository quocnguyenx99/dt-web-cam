import { useMutation } from "@tanstack/react-query";
import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, SearchIcon, ShoppingBagIcon, SparklesIcon, StoreIcon, TicketIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { PUBLIC_FULFILLMENTS, SG_FULFILLMENTS, type PublicFulfillment, type ProductKind } from "@shared/constants";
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

interface OrderFormDraft {
  socialName: string;
  fulfillment: PublicFulfillment | null;
  note: string;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readCartStorage(campaignId: number): Cart {
  try {
    const raw = JSON.parse(sessionStorage.getItem(`cart:${campaignId}`) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function clearCartStorage(campaignId: number) {
  try {
    sessionStorage.removeItem(`cart:${campaignId}`);
  } catch {
    // không xoá được thì bỏ qua
  }
}

/** Chỉ đưa ?step=info về bước chọn món khi giỏ thật sự trống và chưa vừa đặt đơn thành công. */
export function shouldRedirectEmptyInfoStep(state: {
  placed: boolean;
  cartReady: boolean;
  productsReady: boolean;
  quantity: number;
  step: "pick" | "info";
}): boolean {
  return !state.placed && state.cartReady && state.productsReady && state.quantity === 0 && state.step === "info";
}

function orderFormStorageKey(campaignId: number) {
  return `order-form:${campaignId}`;
}

function readOrderFormDraft(campaignId: number): Partial<OrderFormDraft> | null {
  try {
    const raw = sessionStorage.getItem(orderFormStorageKey(campaignId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeOrderFormDraft(campaignId: number, draft: OrderFormDraft) {
  try {
    sessionStorage.setItem(orderFormStorageKey(campaignId), JSON.stringify(draft));
  } catch {
    // không lưu được thì bỏ qua
  }
}

function clearOrderFormDraft(campaignId: number) {
  try {
    sessionStorage.removeItem(orderFormStorageKey(campaignId));
  } catch {
    // không xoá được thì bỏ qua
  }
}

function isPublicFulfillmentValue(value: unknown): value is PublicFulfillment {
  return typeof value === "string" && (PUBLIC_FULFILLMENTS as readonly string[]).includes(value);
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

function renderRuleText(line: string) {
  const parts = line.split(/(\d+(?:[.,]\d+)?\s*(?:món|đ|k|triệu)\b)/gi);
  return parts.map((part, i) =>
    /^\d+(?:[.,]\d+)?\s*(?:món|đ|k|triệu)$/i.test(part) ? (
      <strong key={i} className="font-bold text-foreground">
        {part}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

const PUBLIC_FULFILLMENT_ICON: Record<PublicFulfillment, typeof TicketIcon> = {
  concert_day3: TicketIcon,
  concert_day4: TicketIcon,
  sg_pickup: StoreIcon,
  sg_1012: StoreIcon,
  sg_1112: StoreIcon,
  sg_1212: StoreIcon,
  sg_1312: StoreIcon,
};

/** Giỏ hàng giữ trong phiên, quay lại trang không bị mất. */
function useCart(campaignId: number | undefined) {
  const storageKey = `cart:${campaignId}`;
  const [loadedCampaignId, setLoadedCampaignId] = useState<number | undefined>(() => campaignId);
  const [cart, setCart] = useState<Cart>(() => (campaignId ? readCartStorage(campaignId) : {}));

  useEffect(() => {
    if (!campaignId) return;
    setCart(readCartStorage(campaignId));
    setLoadedCampaignId(campaignId);
  }, [campaignId]);

  const update = (next: Cart) => {
    setCart(next);
    if (!campaignId) return;
    try {
      if (Object.keys(next).length === 0) {
        clearCartStorage(campaignId);
      } else {
        sessionStorage.setItem(storageKey, JSON.stringify(next));
      }
    } catch {
      // không lưu được thì thôi
    }
  };
  return [cart, update, Boolean(campaignId && loadedCampaignId === campaignId)] as const;
}

export default function OrderPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const campaigns = usePublicCampaigns();
  const shop = usePublicShop().data;
  const wanted = Number(params.get("dot")) || undefined;
  const campaign = campaigns.data?.find((c) => c.id === wanted) ?? campaigns.data?.find((c) => c.isOpen);
  const products = usePublicProducts(campaign?.isOpen ? campaign.id : undefined);
  const [cart, setCart, cartReady] = useCart(campaign?.id);
  const step: "pick" | "info" = params.get("step") === "info" ? "info" : "pick";
  const placedRef = useRef(false);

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

  function goToInfo() {
    const next = new URLSearchParams(params);
    next.set("step", "info");
    setParams(next, { state: { orderInfoStep: true } });
  }

  function goBackToPick() {
    const fromPick = (location.state as { orderInfoStep?: boolean } | null)?.orderInfoStep === true;
    if (fromPick) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete("step");
    setParams(next, { replace: true });
  }

  // Nếu vào thẳng ?step=info khi giỏ trống thì đưa về bước chọn món (replace để không kẹt history).
  // Không chạy sau khi đã đặt đơn (placedRef) để tránh setParams ghi đè URL /don/:code?k=... khi BillPage đang lazy-load.
  useEffect(() => {
    if (
      shouldRedirectEmptyInfoStep({
        placed: placedRef.current,
        cartReady,
        productsReady: products.isSuccess,
        quantity: totals.quantity,
        step,
      })
    ) {
      const next = new URLSearchParams(params);
      next.delete("step");
      setParams(next, { replace: true });
    }
  }, [cartReady, products.isSuccess, totals.quantity, step, params, setParams]);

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
          <p className="font-display text-xl font-extrabold text-foreground">Shop đã ngừng nhận đơn</p>
          <p className="font-medium text-[var(--reading-muted)]">Bạn vẫn có thể tra cứu đơn đã đặt.</p>
          <Button asChild variant="outline" className="min-h-11 font-bold text-foreground">
            <Link to="/tra-cuu">Tra cứu đơn</Link>
          </Button>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell
      title="Đặt hàng"
      onBack={step === "info" ? goBackToPick : undefined}
      backLabel={step === "info" ? "Quay lại sửa đơn" : "Về trang chủ"}
      className="pb-40"
    >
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
          key={campaign.id}
          campaignId={campaign.id}
          lines={lines}
          totals={totals}
          onBack={goBackToPick}
          onPlaced={(res) => {
            placedRef.current = true;
            rememberOrder({ ...res, createdAt: Date.now() });
            clearCartStorage(campaign.id);
            clearOrderFormDraft(campaign.id);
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
              <p className="text-xs font-semibold text-white">
                {totals.quantity ? `${totals.quantity} món` : "Chưa chọn món"}
                {totals.discountAmount > 0 ? ` · Giảm ${formatVnd(totals.discountAmount)}` : ""}
              </p>
              <p className="font-display text-lg leading-tight font-extrabold text-[#ff8ab7] tabular-nums">{formatVnd(totals.total)}</p>
            </div>
            <Button
              size="lg"
              disabled={!totals.quantity || !cartRuleCheck.ok}
              onClick={goToInfo}
              className="min-h-11 bg-[var(--action-strong)] font-bold text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950] active:shadow-[0_1px_0_0_var(--action-edge)]"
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
      <div className="w-full min-w-0">
        <h1 className="font-display text-[25px] leading-[1.1] font-extrabold text-foreground">Chọn món</h1>
      </div>

      {parsedRules && (
        <aside
          data-testid="purchase-rules"
          aria-labelledby="rules-heading"
          className="relative w-full min-w-0 rounded-[20px] border border-[var(--rules-line)] bg-[var(--rules-surface)] px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="rules-heading" className="font-display text-[19px] leading-[1.1] font-extrabold text-foreground">
              {parsedRules.heading}
            </h2>
            <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pink px-2.5 py-0.5 text-[11px] font-bold text-foreground">
              ✦ Lưu ý
            </span>
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12.5px] font-medium leading-relaxed text-foreground marker:text-[var(--action-strong)]">
            {parsedRules.bullets.map((line, idx) => (
              <li key={idx}>{renderRuleText(line)}</li>
            ))}
          </ul>
        </aside>
      )}

      <div className="relative w-full min-w-0">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm món"
          className="h-11 pl-10 text-base font-medium text-foreground md:text-base"
          aria-label="Tìm món"
        />
      </div>

      {isPending ? (
        <div className="flex w-full min-w-0 flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-[20px]" />
          ))}
        </div>
      ) : groups.length ? (
        <div className="flex w-full min-w-0 flex-col gap-2.5">
          {groups.map((g) => (
            <ProductCard key={g.name} group={g} cart={cart} setQty={setQty} />
          ))}
        </div>
      ) : (
        <div className="flex w-full min-w-0 flex-col items-center gap-2 py-10 text-center text-foreground">
          <span className="flex size-12 items-center justify-center rounded-full bg-lavender text-info" aria-hidden="true">
            <SparklesIcon className="size-6" />
          </span>
          <p className="font-semibold text-foreground">{products?.length ? "Không có món phù hợp" : "Shop chưa đăng món nào cho đợt này"}</p>
        </div>
      )}
    </>
  );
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
  const totalQty = variants.reduce((sum, v) => sum + (v.soldOut ? 0 : (cart[v.id] ?? 0)), 0);
  const selectedQty = selected.soldOut ? 0 : (cart[selected.id] ?? 0);
  const selectedLabel = formatVariantChip(selected.variant);

  return (
    <article
      className={cn(
        "flex flex-col gap-2.5 rounded-[20px] border px-3.5 py-3 transition-colors",
        allSoldOut
          ? "border-border bg-[var(--sold-out-surface)]"
          : totalQty > 0
            ? "border-2 border-[var(--action-strong)] bg-card"
            : "border-border bg-card",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className={cn("font-sans text-[14px] leading-[1.35] font-bold sm:text-[15px]", allSoldOut ? "text-[var(--sold-out-ink)]" : "text-foreground")}>
              {name}
            </h3>
            {allSoldOut && (
              <Badge variant="soldOut" className="border-[#c9a3b2] bg-white font-bold text-foreground">
                Sold out
              </Badge>
            )}
          </div>
          {!multi && selectedLabel && <p className="text-xs font-medium text-[var(--reading-muted)]">{selectedLabel}</p>}
          <p className={cn("mt-0.5 font-display text-[17px] leading-tight font-extrabold tabular-nums", allSoldOut ? "text-[var(--sold-out-ink)]" : "text-foreground")}>
            {formatVnd(selected.price)}
          </p>
        </div>

        <div className="ml-auto shrink-0">
          {selected.soldOut ? (
            !allSoldOut && (
              <Badge variant="soldOut" className="border-[#c9a3b2] bg-white font-bold text-foreground">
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
                      ? "border-[var(--action-strong)] bg-pink font-bold text-foreground"
                      : vQty > 0
                        ? "border-[var(--action-strong)]/55 bg-accent/70 font-bold text-foreground"
                        : "border-[#c8b3ba] bg-background font-semibold text-foreground hover:bg-muted/60",
                )}
              >
                <span>{label}</span>
                {v.soldOut ? (
                  <span className="ml-1 text-[11px] font-semibold">· Sold out</span>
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
      <span className="min-w-6 text-center font-display text-base font-extrabold text-foreground tabular-nums">{qty}</span>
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
  const [initialDraft] = useState(() => readOrderFormDraft(campaignId));
  const [socialName, setSocialName] = useState(() =>
    typeof initialDraft?.socialName === "string" ? initialDraft.socialName : (readLocal("my-social-name") ?? ""),
  );
  const [debouncedName, setDebouncedName] = useState(() =>
    (typeof initialDraft?.socialName === "string" ? initialDraft.socialName : (readLocal("my-social-name") ?? "")).trim(),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [fulfillment, setFulfillment] = useState<PublicFulfillment | null>(() => {
    if (initialDraft && "fulfillment" in initialDraft) {
      if (initialDraft.fulfillment === null) return null;
      if (isPublicFulfillmentValue(initialDraft.fulfillment)) return initialDraft.fulfillment;
    }
    // Không chọn sẵn ngày nhận: khách phải tự bấm ngày để tránh đặt nhầm ngày.
    const available = getAvailablePublicFulfillments(Date.now());
    return available.length === 1 ? available[0].value : null;
  });
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [note, setNote] = useState(() => (typeof initialDraft?.note === "string" ? initialDraft.note : ""));
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const socialInputRef = useRef<HTMLInputElement>(null);
  const fulfillmentSectionRef = useRef<HTMLElement>(null);
  const submittedRef = useRef(false);

  useEffect(() => {
    if (submittedRef.current) return;
    writeOrderFormDraft(campaignId, { socialName, fulfillment, note });
  }, [campaignId, socialName, fulfillment, note]);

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
      nextErrors.fulfillment = "Vui lòng chọn ngày nhận hàng";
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
      submittedRef.current = true;
      onPlaced(res);
    } catch (err) {
      const fields = err instanceof ApiError ? (err.data as { fields?: Record<string, string> } | null)?.fields : undefined;
      if (fields) setErrors(fields);
      toast.error(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div
        data-slot="sticky-back-bar"
        className="sticky top-14 z-20 -mx-4 -mt-5 border-b border-border/70 bg-background/95 px-4 py-2.5 backdrop-blur"
      >
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          className="min-h-11 w-full justify-center gap-2 rounded-2xl border-2 border-[var(--action-strong)]/40 bg-card px-4 font-bold text-foreground shadow-xs hover:bg-accent"
        >
          <ArrowLeftIcon className="size-4 text-[var(--action-strong)]" />
          <span>Quay lại sửa đơn</span>
        </Button>
      </div>
      <h1 className="font-display text-[23px] leading-[1.1] font-extrabold text-foreground">Thông tin nhận hàng</h1>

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
          <Label htmlFor="social" className="text-[13px] leading-snug font-bold text-foreground">
            Nhập tên Threads của bạn (giống ô đỏ ở hình trên)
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
            className="h-11 rounded-xl border-[#785e6a] text-base font-medium text-foreground md:text-base"
          />
          {errors.socialName && (
            <p id="social-error" className="text-sm font-medium text-destructive" role="alert">
              {errors.socialName}
            </p>
          )}
        </div>
        <p id="social-help" className="text-xs font-medium leading-relaxed text-[var(--reading-muted)]">
          Nhớ nhập đúng tên Threads bạn dùng nhắn tin với shop để shop tìm được đơn.
        </p>

        {!purchaseRuleCheck.ok && purchaseRuleCheck.message && (
          <div role="alert" className="mt-1 flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{purchaseRuleCheck.message}</span>
          </div>
        )}
      </section>

      <section ref={fulfillmentSectionRef} className="flex flex-col gap-2" role="radiogroup" aria-label="Cách nhận hàng">
        <h2 className="font-display text-lg font-extrabold text-foreground">Bạn nhận hàng thế nào?</h2>
        {expiredNotice && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-warning/50 bg-warning/10 px-3 py-2.5 text-xs font-medium text-foreground">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{expiredNotice}</span>
          </div>
        )}
        {(() => {
          const clearFulfillmentError = () => {
            setExpiredNotice(null);
            setErrors((prev) => {
              const next = { ...prev };
              delete next.fulfillment;
              return next;
            });
          };
          const availableOptions = PUBLIC_FULFILLMENT_OPTIONS.filter((opt) => isFulfillmentAvailable(opt.value, nowMs));
          const isSg = (v: PublicFulfillment | null) => !!v && (SG_FULFILLMENTS as readonly string[]).includes(v);
          const sgOptions = availableOptions.filter((opt) => isSg(opt.value));
          const otherOptions = availableOptions.filter((opt) => !isSg(opt.value));
          const sgActive = isSg(fulfillment) || (fulfillment === null && otherOptions.length === 0);
          const selectedSg = sgOptions.find((opt) => opt.value === fulfillment);
          const chipLabel = (value: PublicFulfillment, label: string) =>
            value === "sg_pickup" ? "Chưa chốt ngày / ship sau" : label.replace("Nhận tại Sài Gòn ", "Ngày ");

          return (
            <>
              {otherOptions.map((opt) => {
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
                      clearFulfillmentError();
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
                      <span className="block font-bold text-foreground">{opt.label}</span>
                      <span className="block text-sm font-medium text-[var(--reading-muted)]">{opt.hint}</span>
                    </span>
                  </button>
                );
              })}
              {sgOptions.length > 0 && (
                <div
                  className={cn(
                    "flex flex-col gap-3 rounded-[20px] border-2 p-4 transition-colors",
                    sgActive ? "border-[var(--action-strong)] bg-pink/60" : "border-border bg-card",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", sgActive ? "bg-[var(--action-strong)] text-white" : "bg-muted text-plum")}>
                      <StoreIcon className="size-5" />
                    </span>
                    <span>
                      <span className="block font-bold text-foreground">Nhận tại Sài Gòn / ship hàng</span>
                      <span className="block text-sm font-medium text-[var(--reading-muted)]">
                        {selectedSg ? selectedSg.hint : "Chọn ngày bạn muốn nhận hàng"}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sgOptions.map((opt) => {
                      const active = fulfillment === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setFulfillment(opt.value);
                            clearFulfillmentError();
                          }}
                          className={cn(
                            "min-h-10 rounded-full border-2 px-4 text-sm font-bold transition-colors",
                            active
                              ? "border-[var(--action-strong)] bg-[var(--action-strong)] text-white"
                              : "border-border bg-card text-foreground hover:bg-muted/40",
                          )}
                        >
                          {chipLabel(opt.value, opt.label)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          );
        })()}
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
          className="text-base font-medium text-foreground md:text-base"
          placeholder="Ví dụ: nhận giúp bạn mình, khung giờ tiện nhận…"
        />
      </Field>
      {/* Bẫy bot: người thật không thấy ô này */}
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <section className="rounded-[20px] border border-border bg-card p-4">
        <h2 className="mb-2 font-display text-lg font-extrabold text-foreground">Đơn của bạn</h2>
        <ul className="flex flex-col gap-1.5 text-sm text-foreground">
          {lines.map((l) => (
            <li key={l.product.id} className="flex justify-between gap-3">
              <span className="font-medium">
                {l.product.name}
                {l.product.variant ? ` (${l.product.variant})` : ""} × <b className="font-bold">{l.quantity}</b>
              </span>
              <span className="shrink-0 font-bold tabular-nums">{formatVnd(l.product.price * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 flex flex-col gap-1 border-t pt-3 text-sm">
          <div className="flex justify-between font-medium text-[var(--reading-muted)]">
            <dt>Tiền hàng ({totals.quantity} món)</dt>
            <dd className="font-bold text-foreground tabular-nums">{formatVnd(totals.subtotal)}</dd>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex justify-between font-bold text-success">
              <dt>Khuyến mãi</dt>
              <dd className="tabular-nums">-{formatVnd(totals.discountAmount)}</dd>
            </div>
          )}
          <div className="mt-1 flex items-baseline justify-between">
            <dt className="font-display text-lg font-extrabold text-foreground">Tổng cộng</dt>
            <dd className="font-display text-2xl font-extrabold text-primary tabular-nums">{formatVnd(totals.total)}</dd>
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-muted/80 px-3 py-2 text-center text-xs font-medium text-foreground">
          Thanh toán tiền mặt hoặc chuyển khoản trực tiếp khi nhận hàng.
        </p>
      </section>

      <Button
        type="submit"
        size="lg"
        disabled={place.isPending || !purchaseRuleCheck.ok}
        className="min-h-12 w-full rounded-2xl bg-[var(--action-strong)] font-bold text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950] active:shadow-[0_1px_0_0_var(--action-edge)]"
      >
        {place.isPending && <Loader2Icon className="animate-spin" />}
        Đặt hàng
      </Button>
      <p className="-mt-2 text-center text-sm font-medium text-[var(--reading-muted)]">
        Đặt xong bạn sẽ nhận bill. Gửi ảnh bill hoặc chụp màn hình vào inbox Threads để shop xác nhận.
      </p>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="font-bold text-foreground">{label}</Label>
      {children}
      {error && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
