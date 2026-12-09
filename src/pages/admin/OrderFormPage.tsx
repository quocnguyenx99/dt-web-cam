import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, UserIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { FULFILLMENT_LABEL, type Fulfillment, PLATFORM_LABEL, type ProductKind, PUBLIC_FULFILLMENTS, type PublicFulfillment } from "@shared/constants";
import { getAvailablePublicFulfillments } from "@shared/fulfillment";
import { calcTotals } from "@shared/pricing";
import { EMPTY_PURCHASE_USAGE, evaluatePurchaseRules } from "@shared/purchase-rules";
import type { Customer, CustomerWithOpenOrders, OrderDetail, Product, PurchaseRuleViolation } from "@shared/types";
import { CustomerPicker, MergePrompt } from "@/components/customer-picker";
import { ProductImage } from "@/components/order-bits";
import { ProductPicker } from "@/components/product-picker";
import { extractPurchaseLimitViolation, PurchaseLimitDialog } from "@/components/purchase-limit-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { useCurrentCampaign } from "@/lib/campaign";
import { formatVnd } from "@/lib/format";
import { useAdminPurchaseUsage, useCreateOrder, useCustomer, useOrder, useUpdateOrder } from "@/lib/queries";
import { cn } from "@/lib/utils";

interface CartLine {
  key: string;
  itemId?: number;
  productId: number | null;
  productKind: ProductKind;
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
}

function isPublicFulfillment(value: Fulfillment): value is PublicFulfillment {
  return (PUBLIC_FULFILLMENTS as readonly string[]).includes(value);
}

export default function OrderFormPage() {
  const { id } = useParams();
  const orderId = id ? Number(id) : undefined;
  const order = useOrder(orderId);

  if (orderId) {
    if (order.isPending) return <Skeleton className="h-60" />;
    if (!order.data) return <p className="py-10 text-center font-medium text-muted-foreground">Không tìm thấy đơn hàng</p>;
    if (order.data.cancelledAt || order.data.status === "delivered") {
      return (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="font-semibold text-foreground">Đơn #{order.data.code} đã {order.data.cancelledAt ? "huỷ" : "giao"}, không sửa món được nữa.</p>
          <Button asChild>
            <Link to={`/admin/orders/new?customerId=${order.data.customerId}`}>Tạo đơn mới cho khách này</Link>
          </Button>
        </div>
      );
    }
    return <OrderEditor key={order.data.id} existing={order.data} />;
  }
  return <OrderEditor />;
}

function OrderEditor({ existing }: { existing?: OrderDetail }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();
  const current = useCurrentCampaign().campaign;
  const campaignId = existing?.campaignId ?? current?.id;

  const [customer, setCustomer] = useState<Customer | null>(existing?.customer ?? null);
  const [mergeCandidate, setMergeCandidate] = useState<CustomerWithOpenOrders | null>(null);
  const [cart, setCart] = useState<CartLine[]>(
    () =>
      existing?.items.map((i) => ({
        key: `i${i.id}`,
        itemId: i.id,
        productId: i.productId,
        productKind: i.productKind,
        name: i.name,
        imageKey: i.imageKey,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })) ?? [],
  );
  // Đơn mới không thu phí cam (feeRate = 0); đơn cũ giữ lại phí nếu có
  const feeMode = existing?.feeMode ?? "per_item";
  const feeRate = existing?.feeRate ?? 0;
  const [note, setNote] = useState(existing?.noteInternal ?? "");
  const [fulfillment, setFulfillment] = useState<Fulfillment>(
    () => existing?.fulfillment ?? getAvailablePublicFulfillments(Date.now())[0]?.value ?? "sg_pickup",
  );
  const fulfillmentOptions: Fulfillment[] =
    existing && !isPublicFulfillment(existing.fulfillment)
      ? [...PUBLIC_FULFILLMENTS, existing.fulfillment]
      : [...PUBLIC_FULFILLMENTS];
  const [recipientName, setRecipientName] = useState(existing?.recipientName ?? "");
  const [recipientPhone, setRecipientPhone] = useState(existing?.recipientPhone ?? "");
  const [recipientAddress, setRecipientAddress] = useState(existing?.recipientAddress ?? "");
  const [shippingFee, setShippingFee] = useState<number | null>(existing?.shippingFee ?? null);
  const [changingCustomer, setChangingCustomer] = useState(false);
  const [limitViolation, setLimitViolation] = useState<PurchaseRuleViolation | null>(null);

  // Mở từ "Tạo đơn mới cho khách này" (?customerId=) → chọn sẵn khách, vẫn hỏi gộp nếu có đơn mở
  const presetId = Number(searchParams.get("customerId")) || undefined;
  const preset = useCustomer(existing ? undefined : presetId);
  useEffect(() => {
    if (!preset.data || customer) return;
    const openOrders = preset.data.orders.filter((o) => !o.cancelledAt && o.status !== "delivered");
    selectCustomer({ ...preset.data.customer, openOrders, orderCount: preset.data.orders.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset.data]);

  const usageQuery = useAdminPurchaseUsage(campaignId, customer?.id, existing?.id);
  const existingUsage = usageQuery.data ?? EMPTY_PURCHASE_USAGE;
  const purchaseRuleCheck = useMemo(
    () =>
      evaluatePurchaseRules(
        existingUsage,
        cart.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, kind: l.productKind })),
        customer?.socialName,
      ),
    [existingUsage, cart, customer?.socialName],
  );

  const shipping = fulfillment === "sg_ship" ? shippingFee : null;
  const totals = calcTotals(cart, feeMode, feeRate, shipping, existing?.discountAmount ?? 0);
  const quantities = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of cart) if (l.productId) m.set(l.productId, (m.get(l.productId) ?? 0) + l.quantity);
    return m;
  }, [cart]);

  function setProductQty(p: Product, nextQty: number) {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (nextQty <= 0) {
        if (idx < 0) return prev;
        return prev.filter((l) => l.productId !== p.id);
      }
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: nextQty } : l));
      }
      const name = p.variant ? `${p.name} – ${p.variant}` : p.name;
      return [
        ...prev,
        {
          key: `p${p.id}-${Date.now()}`,
          productId: p.id,
          productKind: p.kind,
          name,
          imageKey: p.imageKey,
          unitPrice: p.price,
          quantity: nextQty,
        },
      ];
    });
  }

  function changeQty(key: string, delta: number) {
    setCart((prev) => prev.flatMap((l) => (l.key !== key ? [l] : l.quantity + delta <= 0 ? [] : [{ ...l, quantity: l.quantity + delta }])));
  }

  function selectCustomer(c: CustomerWithOpenOrders) {
    setCustomer(c);
    setChangingCustomer(false);
    // Sửa đơn có sẵn (đổi khách gõ nhầm tên) thì không hỏi gộp đơn
    // Chỉ gộp được vào đơn cùng đợt
    const sameCampaign = c.openOrders.filter((o) => o.campaignId === campaignId);
    setMergeCandidate(!existing && sameCampaign.length > 0 ? { ...c, openOrders: sameCampaign } : null);
  }

  // Cảnh báo trước khi lưu (sửa đơn): thêm món vào đơn đã soạn xong / đã thu tiền
  const addedQty = existing
    ? cart.reduce((s, l) => {
        const before = existing.items.find((i) => i.id === l.itemId)?.quantity ?? 0;
        return s + Math.max(0, l.quantity - before);
      }, 0)
    : 0;
  const willRevertStatus = existing?.status === "ready" && addedQty > 0;
  const willRevertPayment = existing?.paymentStatus === "paid" && totals.total > existing.paidAmount;

  async function save(overrideLimit = false) {
    if (!customer) return toast.error("Chọn khách hàng trước");
    if (!cart.length) return toast.error("Chọn ít nhất 1 món");
    if (cart.some((l) => !l.itemId && !l.productId)) return toast.error("Có món không còn tồn tại");
    if (!campaignId) return toast.error("Chọn đợt bán trước");
    const items = cart.map((l) => ({ itemId: l.itemId, productId: l.productId ?? 0, quantity: l.quantity }));
    const delivery = { fulfillment, recipientName, recipientPhone, recipientAddress, shippingFee: shipping };
    try {
      if (existing) {
        const res = await updateOrder.mutateAsync({
          id: existing.id,
          input: { customerId: customer.id, items, feeMode, feeRate, noteInternal: note, ...delivery, ...(overrideLimit ? { overrideLimit: true } : {}) },
        });
        setLimitViolation(null);
        toast.success(`Đã lưu đơn #${res.order.code}`);
        if (res.revertedToPreparing) toast.info('Đơn đã chuyển về "Đã tiếp nhận" vì có món mới');
        if (res.revertedToUnpaid) toast.warning(`Đơn chuyển về "Chưa thu" – cần thu thêm ${formatVnd(res.extraToCollect)}`);
        navigate(`/admin/orders/${existing.id}`, { replace: true });
      } else {
        const createFulfillment: PublicFulfillment = isPublicFulfillment(fulfillment) ? fulfillment : "sg_pickup";
        const created = await createOrder.mutateAsync({
          campaignId,
          customerId: customer.id,
          items,
          feeMode,
          feeRate,
          noteInternal: note,
          ...delivery,
          fulfillment: createFulfillment,
          ...(overrideLimit ? { overrideLimit: true } : {}),
        });
        setLimitViolation(null);
        toast.success(`Đã tạo đơn #${created.code} cho ${created.socialName}`);
        navigate(`/admin/orders/${created.id}`, { replace: true });
      }
    } catch (err) {
      const violation = !overrideLimit ? extractPurchaseLimitViolation(err) : null;
      if (violation) {
        setLimitViolation(violation);
        return;
      }
      setLimitViolation(null);
      toast.error(errorMessage(err));
    }
  }

  const pending = createOrder.isPending || updateOrder.isPending;

  return (
    <div className="flex flex-col gap-5 pb-24">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Quay lại">
          <ArrowLeftIcon />
        </Button>
        <h1 className="text-xl font-extrabold text-foreground">{existing ? `Sửa đơn #${existing.code}` : "Tạo đơn mới"}</h1>
      </div>

      {/* 1. Khách hàng */}
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-extrabold text-foreground">1. Khách hàng</h2>
        {customer && !changingCustomer ? (
          <Card className="flex items-center gap-3 p-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <UserIcon className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="break-words font-bold text-foreground">{customer.socialName}</p>
              <p className="text-xs font-medium text-muted-foreground">
                {customer.platform ? `${PLATFORM_LABEL[customer.platform]}` : ""}
                {existingUsage.orderCount > 0 && (
                  <>
                    {customer.platform ? " · " : ""}
                    Đã đặt {existingUsage.quantity} món ({formatVnd(existingUsage.value)}) trong đợt này
                  </>
                )}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                // Sửa đơn: giữ khách cũ cho tới khi chọn khách mới
                if (existing) setChangingCustomer(true);
                else setCustomer(null);
                setMergeCandidate(null);
              }}
            >
              Đổi
            </Button>
          </Card>
        ) : (
          <>
            <CustomerPicker onSelect={selectCustomer} />
            {changingCustomer && (
              <Button variant="ghost" size="sm" className="w-fit" onClick={() => setChangingCustomer(false)}>
                Giữ khách {customer?.socialName}
              </Button>
            )}
          </>
        )}
        {mergeCandidate && (
          <MergePrompt customer={mergeCandidate} onMerge={(oid) => navigate(`/admin/orders/${oid}/edit`)} onCreateNew={() => setMergeCandidate(null)} />
        )}
      </section>

      {customer && !mergeCandidate && (
        <>
          {/* 2. Món đã chọn */}
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-foreground">2. Món đã chọn ({totals.quantity})</h2>
            {cart.length ? (
              <Card className="divide-y">
                {cart.map((l) => (
                  <div key={l.key} className="flex items-center gap-3 p-3">
                    <ProductImage imageKey={l.imageKey} name={l.name} className="size-12 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-bold text-foreground">{l.name}</p>
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                        {formatVnd(l.unitPrice)}
                        {existing && !l.itemId && <Badge variant="new">Mới thêm</Badge>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" size="icon-sm" onClick={() => changeQty(l.key, -1)} aria-label="Bớt">
                        {l.quantity === 1 ? <XIcon /> : <MinusIcon />}
                      </Button>
                      <span className="w-7 text-center font-bold text-foreground">{l.quantity}</span>
                      <Button variant="outline" size="icon-sm" onClick={() => changeQty(l.key, 1)} aria-label="Thêm">
                        <PlusIcon />
                      </Button>
                    </div>
                  </div>
                ))}
              </Card>
            ) : (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm font-medium text-muted-foreground">Chọn phân loại và số lượng sản phẩm bên dưới</p>
            )}
          </section>

          {/* 3. Chọn sản phẩm */}
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-foreground">3. Chọn sản phẩm</h2>
            {campaignId && <ProductPicker campaignId={campaignId} quantities={quantities} onSetQty={setProductQty} />}
          </section>

          {/* 4. Nhận hàng */}
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-foreground">4. Nhận hàng</h2>
            <Card className="flex flex-col gap-4 p-4">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Hình thức nhận">
                {fulfillmentOptions.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={fulfillment === f}
                    onClick={() => setFulfillment(f)}
                    className={cn(
                      "rounded-full border-2 px-3 py-1.5 text-sm font-bold",
                      fulfillment === f ? "border-primary bg-pink text-foreground" : "border-border bg-card text-foreground",
                    )}
                  >
                    {FULFILLMENT_LABEL[f]}
                  </button>
                ))}
              </div>
              {fulfillment === "sg_ship" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="r-name">Người nhận</Label>
                      <Input id="r-name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="r-phone">SĐT</Label>
                      <Input id="r-phone" type="tel" inputMode="tel" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="r-addr">Địa chỉ</Label>
                    <Textarea id="r-addr" value={recipientAddress} onChange={(e) => setRecipientAddress(e.target.value)} maxLength={300} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ship-fee">Phí ship (để trống = báo sau)</Label>
                    <Input
                      id="ship-fee"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1000}
                      value={shippingFee ?? ""}
                      onChange={(e) => setShippingFee(e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                    />
                  </div>
                </>
              )}
              {existing?.customerNote && <p className="rounded-xl bg-butter/70 px-3 py-2 text-sm font-medium text-foreground">Khách ghi: {existing.customerNote}</p>}
            </Card>
          </section>

          {/* 5. Ghi chú & tổng kết */}
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-foreground">5. Ghi chú & tổng kết</h2>
            <Card className="flex flex-col gap-4 p-4">
              <div className="grid gap-1.5">
                <Label htmlFor="note">Ghi chú nội bộ (khách không thấy)</Label>
                <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="vd: khách hẹn nhận chiều thứ 7" />
              </div>
              <dl className="flex flex-col gap-1 border-t pt-3 text-sm">
                <div className="flex justify-between font-medium text-muted-foreground">
                  <dt>Tiền hàng</dt>
                  <dd className="tabular-nums">{formatVnd(totals.subtotal)}</dd>
                </div>
                {totals.discountAmount > 0 && (
                  <div className="flex justify-between font-bold text-success">
                    <dt>Khuyến mãi</dt>
                    <dd className="tabular-nums">-{formatVnd(totals.discountAmount)}</dd>
                  </div>
                )}
                {totals.feeAmount > 0 && (
                  <div className="flex justify-between font-medium text-muted-foreground">
                    <dt>Phí cam</dt>
                    <dd className="tabular-nums">{formatVnd(totals.feeAmount)}</dd>
                  </div>
                )}
                {fulfillment === "sg_ship" && (
                  <div className="flex justify-between font-medium text-muted-foreground">
                    <dt>Phí ship</dt>
                    <dd className="tabular-nums">{shippingFee === null ? "Báo sau" : formatVnd(shippingFee)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-base font-extrabold text-foreground">
                  <dt>Tổng cộng</dt>
                  <dd className="text-primary tabular-nums">{formatVnd(totals.total)}</dd>
                </div>
              </dl>
            </Card>
          </section>

          {cart.length > 0 && !purchaseRuleCheck.ok && purchaseRuleCheck.message && (
            <div role="alert" className="flex gap-2 rounded-xl border border-warning/60 bg-warning/15 p-3 text-sm text-foreground">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="flex flex-col gap-1">
                <p className="font-bold">Cảnh báo vượt rule mua hàng (cần xác nhận khi lưu)</p>
                <p className="font-medium">{purchaseRuleCheck.message}</p>
              </div>
            </div>
          )}

          {(willRevertStatus || willRevertPayment) && (
            <div className="flex gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm font-medium text-foreground">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="flex flex-col gap-1">
                {willRevertStatus && <p>Đơn đang "Đã đủ hàng" sẽ chuyển về "Đã tiếp nhận" để soạn thêm món mới.</p>}
                {willRevertPayment && existing && (
                  <p>
                    Đơn đã thu {formatVnd(existing.paidAmount)}, sẽ chuyển "Chưa thu" và cần thu thêm <b>{formatVnd(totals.total - existing.paidAmount)}</b>.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 px-4 py-3 backdrop-blur md:bottom-0 md:pl-60">
            <div className="mx-auto flex max-w-3xl items-center gap-3">
              <div className="flex-1">
                <p className="text-xs font-semibold text-muted-foreground">
                  {totals.quantity} món{totals.discountAmount > 0 ? ` · Giảm ${formatVnd(totals.discountAmount)}` : ""}
                </p>
                <p className="text-lg font-extrabold text-primary tabular-nums">{formatVnd(totals.total)}</p>
              </div>
              <Button size="lg" onClick={() => void save(false)} disabled={pending || !cart.length}>
                {pending && <Loader2Icon className="animate-spin" />}
                {existing ? "Lưu thay đổi" : "Tạo đơn"}
              </Button>
            </div>
          </div>
        </>
      )}

      <PurchaseLimitDialog
        violation={limitViolation}
        onClose={() => setLimitViolation(null)}
        onConfirmOverride={() => save(true)}
        pending={pending}
      />
    </div>
  );
}
