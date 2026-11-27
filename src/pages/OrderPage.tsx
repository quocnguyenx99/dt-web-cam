import { useMutation } from "@tanstack/react-query";
import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, SearchIcon, StoreIcon, TicketIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import type { PublicFulfillment } from "@shared/constants";
import {
  getAvailablePublicFulfillments,
  getExpiredFulfillmentMessage,
  isFulfillmentAvailable,
  PUBLIC_FULFILLMENT_OPTIONS,
} from "@shared/fulfillment";
import { normalizeName } from "@shared/normalize";
import { calcTotals } from "@shared/pricing";
import { EMPTY_PURCHASE_USAGE, evaluatePurchaseRules } from "@shared/purchase-rules";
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
          <p className="font-display text-xl font-bold">Shop đã ngừng nhận đơn</p>
          <p className="text-muted-foreground">Bạn vẫn có thể tra cứu đơn đã đặt.</p>
          <Button asChild variant="outline">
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
              className="mx-auto flex w-full max-w-md items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive backdrop-blur"
            >
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{cartRuleCheck.message}</span>
            </div>
          )}
          <div className="mx-auto flex w-full max-w-md items-center gap-3 rounded-full bg-plum py-2 pr-2 pl-5 text-white shadow-xl">
            <div className="min-w-0 flex-1">
              <p className="text-xs opacity-85">
                {totals.quantity ? `${totals.quantity} món` : "Chưa chọn món"}
                {totals.discountAmount > 0 ? ` · Giảm ${formatVnd(totals.discountAmount)}` : ""}
              </p>
              <p className="font-display text-lg leading-tight font-bold tabular-nums">{formatVnd(totals.total)}</p>
            </div>
            <Button size="lg" disabled={!totals.quantity || !cartRuleCheck.ok} onClick={() => setStep("info")}>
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

  const groups = useMemo(() => {
    const map = new Map<string, PublicProduct[]>();
    for (const p of products ?? []) {
      const list = map.get(p.name) ?? [];
      list.push(p);
      map.set(p.name, list);
    }
    const all: ProductGroup[] = [...map.entries()].map(([name, variants]) => ({ name, variants }));
    if (!q) return all;
    return all.filter((g) =>
      g.variants.some((v) => normalizeName(`${v.name} ${v.variant ?? ""} ${v.collection ?? ""}`).includes(q)),
    );
  }, [products, q]);

  return (
    <>
      <div>
        <h1 className="font-display text-2xl leading-tight font-extrabold">Chọn món</h1>
      </div>

      {purchaseRules && (
        <section
          data-testid="purchase-rules"
          className="rounded-3xl border bg-card p-4 text-sm leading-relaxed whitespace-pre-line text-foreground"
        >
          {purchaseRules}
        </section>
      )}

      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm món" className="pl-10" aria-label="Tìm món" />
      </div>

      {isPending ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-3xl" />
          ))}
        </div>
      ) : groups.length ? (
        <div className="flex flex-col gap-3">
          {groups.map((g) => (
            <ProductCard key={g.name} group={g} cart={cart} setQty={setQty} />
          ))}
        </div>
      ) : (
        <p className="py-10 text-center text-muted-foreground">{products?.length ? "Không có món phù hợp" : "Shop chưa đăng món nào cho đợt này"}</p>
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

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const totalQty = variants.reduce((sum, v) => sum + (v.soldOut ? 0 : (cart[v.id] ?? 0)), 0);
  const selectedQty = selected.soldOut ? 0 : (cart[selected.id] ?? 0);
  const selectedLabel = formatVariantChip(selected.variant);

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-3xl border-2 bg-card p-3.5 transition-colors",
        allSoldOut ? "border-border/60 bg-muted/50 opacity-65" : totalQty > 0 ? "border-primary" : "border-transparent",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm leading-snug font-semibold sm:text-base">{name}</p>
            {allSoldOut && <Badge variant="soldOut">Sold out</Badge>}
          </div>
          {!multi && selectedLabel && <p className="text-xs text-muted-foreground">{selectedLabel}</p>}
          <p className="mt-0.5 font-display text-base font-bold text-primary tabular-nums">{formatVnd(selected.price)}</p>
        </div>
        <div className="shrink-0">
          {selected.soldOut ? (
            !allSoldOut && <Badge variant="soldOut">Sold out</Badge>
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
            const label = formatVariantChip(v.variant) || "Mặc định";
            return (
              <button
                key={v.id}
                type="button"
                disabled={v.soldOut}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(v.id)}
                className={cn(
                  "inline-flex items-center rounded-full border-2 px-2.5 py-1 text-xs font-semibold transition",
                  v.soldOut
                    ? "cursor-not-allowed border-border/60 bg-muted text-muted-foreground opacity-75"
                    : isSelected
                      ? "border-primary bg-pink text-accent-foreground"
                      : vQty > 0
                        ? "border-primary/50 bg-accent/50 text-foreground"
                        : "border-border bg-background text-foreground hover:bg-muted/60",
                )}
              >
                <span>{label}</span>
                {v.soldOut ? (
                  <span className="ml-1 text-[10px] font-medium">· Sold out</span>
                ) : (
                  vQty > 0 && (
                    <span className="ml-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white tabular-nums">
                      {vQty}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function QuantityStepper({ qty, onChange, label }: { qty: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-full bg-muted p-1">
      <button
        type="button"
        disabled={qty <= 0}
        onClick={() => onChange(Math.max(0, qty - 1))}
        className="flex size-8 items-center justify-center rounded-full bg-card text-foreground transition disabled:cursor-not-allowed disabled:opacity-40"
        aria-label={`Giảm số lượng ${label}`}
      >
        <MinusIcon className="size-4" />
      </button>
      <span className="min-w-6 text-center font-display text-base font-bold tabular-nums" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        disabled={qty >= 99}
        onClick={() => onChange(qty + 1)}
        className="flex size-8 items-center justify-center rounded-full bg-primary text-white transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
        aria-label={`Tăng số lượng ${label}`}
      >
        <PlusIcon className="size-4" />
      </button>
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
  const existingUsage = usageQuery.data ?? EMPTY_PURCHASE_USAGE;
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
    if (!socialName.trim()) nextErrors.socialName = "Nhập tên Threads để shop nhận ra bạn";
    if (!fulfillment) {
      nextErrors.fulfillment = "Vui lòng chọn cách nhận hàng";
    } else if (!isFulfillmentAvailable(fulfillment, submitNow)) {
      const msg = getExpiredFulfillmentMessage(fulfillment);
      setFulfillment(null);
      setExpiredNotice(msg);
      nextErrors.fulfillment = msg;
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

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
        <Button type="button" variant="ghost" size="icon-sm" onClick={onBack} aria-label="Quay lại chọn món">
          <ArrowLeftIcon />
        </Button>
        <h1 className="font-display text-2xl font-extrabold">Thông tin nhận hàng</h1>
      </div>

      <section className="flex flex-col gap-2 rounded-3xl bg-card p-4">
        <div data-slot="threads-example" />
        <Field id="social" label="Nhập tên Threads của bạn" error={errors.socialName}>
          <Input
            id="social"
            value={socialName}
            onChange={(e) => setSocialName(e.target.value)}
            autoComplete="nickname"
            maxLength={100}
            aria-invalid={!!errors.socialName}
            aria-describedby="social-help"
            placeholder="@tenthreads"
          />
        </Field>
        <p id="social-help" className="text-xs text-muted-foreground">
          Nhớ nhập đúng tên Threads bạn dùng nhắn tin với shop để shop tìm được đơn.
        </p>

        {debouncedName && usageQuery.data && usageQuery.data.orderCount > 0 && (
          <div className="mt-1 rounded-2xl bg-muted/70 px-3 py-2 text-xs text-foreground">
            Tài khoản này đã đặt{" "}
            <b className="tabular-nums">
              {usageQuery.data.quantity}/{usageQuery.data.maxQuantity} món
            </b>{" "}
            (<b className="tabular-nums">{formatVnd(usageQuery.data.value)}</b>/{formatVnd(usageQuery.data.maxValue)}
            {usageQuery.data.hasBox ? ", rule Box thẻ" : ""}).
          </div>
        )}

        {!purchaseRuleCheck.ok && purchaseRuleCheck.message && (
          <div role="alert" className="mt-1 flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{purchaseRuleCheck.message}</span>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" role="radiogroup" aria-label="Cách nhận hàng">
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
                "flex items-center gap-3 rounded-3xl border-2 p-4 text-left",
                active ? "border-primary bg-pink/60" : "border-transparent bg-card",
              )}
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", active ? "bg-primary text-white" : "bg-muted")}>
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block font-semibold">{opt.label}</span>
                <span className="block text-sm text-muted-foreground">{opt.hint}</span>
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
        <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ví dụ: nhận giúp bạn mình, khung giờ tiện nhận…" />
      </Field>
      {/* Bẫy bot: người thật không thấy ô này */}
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <section className="rounded-3xl bg-card p-4">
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
          <div className="flex justify-between text-muted-foreground">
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
            <dd className="font-display text-2xl font-extrabold text-primary tabular-nums">{formatVnd(totals.total)}</dd>
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-muted/70 px-3 py-2 text-center text-xs text-muted-foreground">
          Thanh toán tiền mặt hoặc chuyển khoản trực tiếp khi nhận hàng.
        </p>
      </section>

      <Button type="submit" size="lg" disabled={place.isPending || !purchaseRuleCheck.ok} className="w-full">
        {place.isPending && <Loader2Icon className="animate-spin" />}
        Đặt hàng
      </Button>
      <p className="-mt-2 text-center text-sm text-muted-foreground">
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
