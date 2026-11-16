import { useMutation } from "@tanstack/react-query";
import { ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, SearchIcon, StoreIcon, TicketIcon, TruckIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { FULFILLMENT_LABEL, type Fulfillment, PLATFORM_LABEL, PLATFORMS, type Platform } from "@shared/constants";
import { normalizeName } from "@shared/normalize";
import { calcTotals } from "@shared/pricing";
import type { PublicOrderInput } from "@shared/schemas";
import type { PublicOrderCreated, PublicProduct } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { PublicShell } from "@/components/public/public-shell";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { billPath, rememberOrder, usePublicCampaigns, usePublicProducts, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

type Cart = Record<number, number>;

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const FULFILLMENT_HINT: Record<Fulfillment, string> = {
  concert: "Nhận trực tiếp ở điểm hẹn ngày concert",
  sg_pickup: "Shop về Sài Gòn rồi hẹn bạn đến lấy",
  sg_ship: "Shop về Sài Gòn rồi gửi ship, phí ship báo sau",
};
const FULFILLMENT_ICON = { concert: TicketIcon, sg_pickup: StoreIcon, sg_ship: TruckIcon };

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
    () => (products.data ?? []).filter((p) => (cart[p.id] ?? 0) > 0).map((p) => ({ product: p, quantity: cart[p.id], unitPrice: p.price })),
    [products.data, cart],
  );
  const totals = calcTotals(lines, shop?.feeMode ?? "per_item", shop?.feeRate ?? 0);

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
    <PublicShell title="Đặt hàng" className="pb-36">
      {step === "pick" ? (
        <PickStep campaignName={campaign.name} products={products.data} isPending={products.isPending} cart={cart} setQty={setQty} />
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
        <div className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-md items-center gap-3 rounded-full bg-plum py-2 pr-2 pl-5 text-white shadow-xl">
            <div className="min-w-0 flex-1">
              <p className="text-xs opacity-80">{totals.quantity ? `${totals.quantity} món` : "Chưa chọn món"}</p>
              <p className="font-display text-lg leading-tight font-bold tabular-nums">{formatVnd(totals.subtotal)}</p>
            </div>
            <Button size="lg" disabled={!totals.quantity} onClick={() => setStep("info")}>
              Tiếp tục
            </Button>
          </div>
        </div>
      )}
    </PublicShell>
  );
}

function PickStep({
  campaignName,
  products,
  isPending,
  cart,
  setQty,
}: {
  campaignName: string;
  products: PublicProduct[] | undefined;
  isPending: boolean;
  cart: Cart;
  setQty: (id: number, qty: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [collection, setCollection] = useState<string | null>(null);
  const collections = useMemo(() => [...new Set((products ?? []).map((p) => p.collection).filter(Boolean))] as string[], [products]);
  const q = normalizeName(search);
  const shown = (products ?? []).filter(
    (p) => (!collection || p.collection === collection) && (!q || normalizeName(`${p.name} ${p.variant ?? ""} ${p.collection ?? ""}`).includes(q)),
  );

  return (
    <>
      <div>
        <h1 className="font-display text-2xl leading-tight font-extrabold">Chọn món</h1>
        <p className="text-muted-foreground">{campaignName}</p>
      </div>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm món" className="pl-10" aria-label="Tìm món" />
      </div>
      {collections.length > 0 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {[null, ...collections].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              onClick={() => setCollection(c)}
              aria-pressed={collection === c}
              className={cn(
                "shrink-0 rounded-full border-2 px-4 py-1.5 text-sm font-semibold",
                collection === c ? "border-plum bg-plum text-white" : "border-border bg-card",
              )}
            >
              {c ?? "Tất cả"}
            </button>
          ))}
        </div>
      )}

      {isPending ? (
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="aspect-[3/4] rounded-3xl" />
          ))}
        </div>
      ) : shown.length ? (
        <div className="grid grid-cols-2 gap-3">
          {shown.map((p) => (
            <ProductTile key={p.id} product={p} qty={cart[p.id] ?? 0} setQty={(n) => setQty(p.id, n)} />
          ))}
        </div>
      ) : (
        <p className="py-10 text-center text-muted-foreground">{products?.length ? "Không có món phù hợp" : "Shop chưa đăng món nào cho đợt này"}</p>
      )}
    </>
  );
}

function ProductTile({ product: p, qty, setQty }: { product: PublicProduct; qty: number; setQty: (n: number) => void }) {
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-3xl border-2 bg-card transition-colors", qty > 0 ? "border-primary" : "border-transparent")}>
      <button type="button" onClick={() => setQty(qty + 1)} className="relative" aria-label={`Thêm ${p.name}${p.variant ? ` ${p.variant}` : ""}`}>
        <ProductImage imageKey={p.imageKey} name={p.name} className="aspect-square w-full rounded-none" />
        {qty > 0 && (
          <span key={qty} className="absolute top-2 right-2 flex size-8 animate-bump items-center justify-center rounded-full bg-primary font-display font-bold text-white shadow">
            {qty}
          </span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 text-sm leading-snug font-semibold">{p.name}</p>
        {p.variant && <p className="w-fit rounded-full bg-lavender px-2 text-xs font-medium text-info">{p.variant}</p>}
        <p className="mt-auto pt-1 font-display text-base font-bold text-primary tabular-nums">{formatVnd(p.price)}</p>
        {qty > 0 ? (
          <div className="flex items-center justify-between rounded-full bg-muted p-1">
            <button type="button" onClick={() => setQty(qty - 1)} className="flex size-8 items-center justify-center rounded-full bg-card" aria-label="Bớt 1">
              <MinusIcon className="size-4" />
            </button>
            <span className="font-display text-lg font-bold tabular-nums">{qty}</span>
            <button type="button" onClick={() => setQty(qty + 1)} className="flex size-8 items-center justify-center rounded-full bg-primary text-white" aria-label="Thêm 1">
              <PlusIcon className="size-4" />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setQty(1)} className="h-10 rounded-full bg-pink font-semibold text-accent-foreground active:scale-[0.98]">
            Thêm vào giỏ
          </button>
        )}
      </div>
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
  lines: { product: PublicProduct; quantity: number }[];
  totals: ReturnType<typeof calcTotals>;
  onBack: () => void;
  onPlaced: (res: PublicOrderCreated) => void;
}) {
  const [socialName, setSocialName] = useState(() => readLocal("my-social-name") ?? "");
  const [platform, setPlatform] = useState<Platform | null>(() => (readLocal("my-platform") as Platform | null) ?? "facebook");
  const [fulfillment, setFulfillment] = useState<Fulfillment>("concert");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const place = useMutation({
    mutationFn: (input: PublicOrderInput) => api<PublicOrderCreated>("/api/public/orders", { method: "POST", json: input }),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!socialName.trim()) nextErrors.socialName = "Nhập tên social để shop nhận ra bạn";
    if (fulfillment === "sg_ship") {
      if (!recipientName.trim()) nextErrors.recipientName = "Nhập tên người nhận";
      if (!/^[0-9+ .-]{8,20}$/.test(recipientPhone.trim())) nextErrors.recipientPhone = "Nhập số điện thoại người nhận";
      if (!recipientAddress.trim()) nextErrors.recipientAddress = "Nhập địa chỉ nhận hàng";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    try {
      localStorage.setItem("my-social-name", socialName.trim());
      if (platform) localStorage.setItem("my-platform", platform);
    } catch {
      // bỏ qua
    }
    try {
      const res = await place.mutateAsync({
        campaignId,
        socialName,
        platform,
        items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        fulfillment,
        recipientName,
        recipientPhone,
        recipientAddress,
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

      <section className="flex flex-col gap-3 rounded-3xl bg-card p-4">
        <Field id="social" label="Tên Facebook / Zalo / IG của bạn" error={errors.socialName}>
          <Input
            id="social"
            value={socialName}
            onChange={(e) => setSocialName(e.target.value)}
            autoComplete="nickname"
            maxLength={100}
            aria-invalid={!!errors.socialName}
            placeholder="Đúng tên bạn nhắn tin với shop"
          />
        </Field>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Bạn nhắn shop qua">
          {PLATFORMS.filter((p) => p !== "other").map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={platform === p}
              onClick={() => setPlatform(p)}
              className={cn("rounded-full border-2 px-3 py-1 text-sm font-semibold", platform === p ? "border-primary bg-pink text-accent-foreground" : "bg-card")}
            >
              {PLATFORM_LABEL[p]}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2" role="radiogroup" aria-label="Cách nhận hàng">
        <h2 className="font-display text-lg font-bold">Bạn nhận hàng thế nào?</h2>
        {(["concert", "sg_pickup", "sg_ship"] as const).map((f) => {
          const Icon = FULFILLMENT_ICON[f];
          const active = fulfillment === f;
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setFulfillment(f)}
              className={cn("flex items-center gap-3 rounded-3xl border-2 p-4 text-left", active ? "border-primary bg-pink/60" : "border-transparent bg-card")}
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", active ? "bg-primary text-white" : "bg-muted")}>
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block font-semibold">{FULFILLMENT_LABEL[f]}</span>
                <span className="block text-sm text-muted-foreground">{FULFILLMENT_HINT[f]}</span>
              </span>
            </button>
          );
        })}
      </section>

      {fulfillment === "sg_ship" && (
        <section className="flex flex-col gap-3 rounded-3xl bg-card p-4">
          <Field id="r-name" label="Người nhận" error={errors.recipientName}>
            <Input id="r-name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} autoComplete="name" aria-invalid={!!errors.recipientName} />
          </Field>
          <Field id="r-phone" label="Số điện thoại" error={errors.recipientPhone}>
            <Input
              id="r-phone"
              type="tel"
              inputMode="tel"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              autoComplete="tel"
              aria-invalid={!!errors.recipientPhone}
            />
          </Field>
          <Field id="r-addr" label="Địa chỉ ở Sài Gòn" error={errors.recipientAddress}>
            <Textarea
              id="r-addr"
              value={recipientAddress}
              onChange={(e) => setRecipientAddress(e.target.value)}
              autoComplete="street-address"
              placeholder="Số nhà, đường, phường, quận"
              maxLength={300}
              aria-invalid={!!errors.recipientAddress}
            />
          </Field>
        </section>
      )}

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
          {totals.feeAmount > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <dt>Phí cam</dt>
              <dd className="tabular-nums">{formatVnd(totals.feeAmount)}</dd>
            </div>
          )}
          {fulfillment === "sg_ship" && (
            <div className="flex justify-between text-muted-foreground">
              <dt>Phí ship</dt>
              <dd>Shop báo sau</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <dt className="font-display text-lg font-bold">Tổng cộng</dt>
            <dd className="font-display text-2xl font-extrabold text-primary tabular-nums">{formatVnd(totals.total)}</dd>
          </div>
        </dl>
      </section>

      <Button type="submit" size="lg" disabled={place.isPending} className="w-full">
        {place.isPending && <Loader2Icon className="animate-spin" />}
        Đặt hàng
      </Button>
      <p className="-mt-2 text-center text-sm text-muted-foreground">Đặt xong bạn sẽ nhận bill. Gửi ảnh bill vào inbox để shop xác nhận.</p>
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
