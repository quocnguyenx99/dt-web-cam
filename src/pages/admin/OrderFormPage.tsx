import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, MinusIcon, PlusIcon, UserIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { FEE_MODE_LABEL, FEE_MODES, type FeeMode, PLATFORM_LABEL } from "@shared/constants";
import { calcTotals } from "@shared/pricing";
import type { Customer, CustomerWithOpenOrders, OrderDetail, Product } from "@shared/types";
import { CustomerPicker, MergePrompt } from "@/components/customer-picker";
import { ProductImage } from "@/components/order-bits";
import { ProductPicker } from "@/components/product-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { useCreateOrder, useCustomer, useOrder, useSettings, useUpdateOrder } from "@/lib/queries";

interface CartLine {
  key: string;
  itemId?: number;
  productId: number | null;
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
}

export default function OrderFormPage() {
  const { id } = useParams();
  const orderId = id ? Number(id) : undefined;
  const order = useOrder(orderId);

  if (orderId) {
    if (order.isPending) return <Skeleton className="h-60" />;
    if (!order.data) return <p className="py-10 text-center text-muted-foreground">Không tìm thấy đơn hàng</p>;
    if (order.data.cancelledAt || order.data.status === "delivered") {
      return (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p>Đơn #{order.data.code} đã {order.data.cancelledAt ? "huỷ" : "giao"}, không sửa món được nữa.</p>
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
  const settings = useSettings();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();

  const [customer, setCustomer] = useState<Customer | null>(existing?.customer ?? null);
  const [mergeCandidate, setMergeCandidate] = useState<CustomerWithOpenOrders | null>(null);
  const [cart, setCart] = useState<CartLine[]>(
    () =>
      existing?.items.map((i) => ({
        key: `i${i.id}`,
        itemId: i.id,
        productId: i.productId,
        name: i.name,
        imageKey: i.imageKey,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })) ?? [],
  );
  const [feeMode, setFeeMode] = useState<FeeMode>(existing?.feeMode ?? "per_item");
  const [feeRate, setFeeRate] = useState<number>(existing?.feeRate ?? 0);
  const [feeTouched, setFeeTouched] = useState(!!existing);
  const [note, setNote] = useState(existing?.noteInternal ?? "");

  // Đơn mới: điền phí cam mặc định từ Cài đặt
  useEffect(() => {
    if (!feeTouched && settings.data) {
      setFeeMode(settings.data.feeMode);
      setFeeRate(settings.data.feeRate);
    }
  }, [settings.data, feeTouched]);

  // Mở từ "Tạo đơn mới cho khách này" (?customerId=) → chọn sẵn khách, vẫn hỏi gộp nếu có đơn mở
  const presetId = Number(searchParams.get("customerId")) || undefined;
  const preset = useCustomer(existing ? undefined : presetId);
  useEffect(() => {
    if (!preset.data || customer) return;
    const openOrders = preset.data.orders.filter((o) => !o.cancelledAt && o.status !== "delivered");
    selectCustomer({ ...preset.data.customer, openOrders, orderCount: preset.data.orders.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset.data]);

  const totals = calcTotals(cart, feeMode, feeRate);
  const quantities = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of cart) if (l.productId) m.set(l.productId, (m.get(l.productId) ?? 0) + l.quantity);
    return m;
  }, [cart]);

  function addProduct(p: Product) {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (idx >= 0) return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      const name = p.variant ? `${p.name} – ${p.variant}` : p.name;
      return [...prev, { key: `p${p.id}-${Date.now()}`, productId: p.id, name, imageKey: p.imageKey, unitPrice: p.price, quantity: 1 }];
    });
  }

  function changeQty(key: string, delta: number) {
    setCart((prev) => prev.flatMap((l) => (l.key !== key ? [l] : l.quantity + delta <= 0 ? [] : [{ ...l, quantity: l.quantity + delta }])));
  }

  function selectCustomer(c: CustomerWithOpenOrders) {
    setCustomer(c);
    setMergeCandidate(c.openOrders.length ? c : null);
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

  async function save() {
    if (!customer) return toast.error("Chọn khách hàng trước");
    if (!cart.length) return toast.error("Chọn ít nhất 1 món");
    if (cart.some((l) => !l.itemId && !l.productId)) return toast.error("Có món không còn tồn tại");
    const items = cart.map((l) => ({ itemId: l.itemId, productId: l.productId ?? 0, quantity: l.quantity }));
    try {
      if (existing) {
        const res = await updateOrder.mutateAsync({ id: existing.id, input: { items, feeMode, feeRate, noteInternal: note } });
        toast.success(`Đã lưu đơn #${res.order.code}`);
        if (res.revertedToPreparing) toast.info("Đơn đã chuyển về \"Đang soạn\" vì có món mới");
        if (res.revertedToUnpaid) toast.warning(`Đơn chuyển về "Chưa thu" – cần thu thêm ${formatVnd(res.extraToCollect)}`);
        navigate(`/admin/orders/${existing.id}`, { replace: true });
      } else {
        const created = await createOrder.mutateAsync({ customerId: customer.id, items, feeMode, feeRate, noteInternal: note });
        toast.success(`Đã tạo đơn #${created.code} cho ${created.socialName}`);
        navigate(`/admin/orders/${created.id}`, { replace: true });
      }
    } catch (err) {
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
        <h1 className="text-lg font-bold">{existing ? `Sửa đơn #${existing.code}` : "Tạo đơn mới"}</h1>
      </div>

      {/* 1. Khách hàng */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase">1. Khách hàng</h2>
        {customer ? (
          <Card className="flex items-center gap-3 p-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <UserIcon className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{customer.socialName}</p>
              {customer.platform && <p className="text-xs text-muted-foreground">{PLATFORM_LABEL[customer.platform]}</p>}
            </div>
            {!existing && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCustomer(null);
                  setMergeCandidate(null);
                }}
              >
                Đổi
              </Button>
            )}
          </Card>
        ) : (
          <CustomerPicker onSelect={selectCustomer} />
        )}
        {mergeCandidate && (
          <MergePrompt customer={mergeCandidate} onMerge={(oid) => navigate(`/admin/orders/${oid}/edit`)} onCreateNew={() => setMergeCandidate(null)} />
        )}
      </section>

      {customer && !mergeCandidate && (
        <>
          {/* 2. Món đã chọn */}
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase">2. Món đã chọn ({totals.quantity})</h2>
            {cart.length ? (
              <Card className="divide-y">
                {cart.map((l) => (
                  <div key={l.key} className="flex items-center gap-3 p-3">
                    <ProductImage imageKey={l.imageKey} name={l.name} className="size-12 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.name}</p>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {formatVnd(l.unitPrice)}
                        {existing && !l.itemId && <Badge variant="new">Mới thêm</Badge>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" size="icon-sm" onClick={() => changeQty(l.key, -1)} aria-label="Bớt">
                        {l.quantity === 1 ? <XIcon /> : <MinusIcon />}
                      </Button>
                      <span className="w-7 text-center font-semibold">{l.quantity}</span>
                      <Button variant="outline" size="icon-sm" onClick={() => changeQty(l.key, 1)} aria-label="Thêm">
                        <PlusIcon />
                      </Button>
                    </div>
                  </div>
                ))}
              </Card>
            ) : (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">Chạm vào sản phẩm bên dưới để thêm vào đơn</p>
            )}
          </section>

          {/* 3. Chọn sản phẩm */}
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase">3. Chọn sản phẩm</h2>
            <ProductPicker quantities={quantities} onAdd={addProduct} />
          </section>

          {/* 4. Phí & ghi chú */}
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase">4. Phí cam & ghi chú</h2>
            <Card className="flex flex-col gap-4 p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="fee-mode">Cách tính phí</Label>
                  <NativeSelect
                    id="fee-mode"
                    value={feeMode}
                    onChange={(e) => {
                      setFeeTouched(true);
                      setFeeMode(e.target.value as FeeMode);
                    }}
                  >
                    {FEE_MODES.map((m) => (
                      <option key={m} value={m}>
                        {FEE_MODE_LABEL[m]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="fee-rate">{feeMode === "per_item" ? "Phí mỗi món (đ)" : "Phí cả đơn (đ)"}</Label>
                  <Input
                    id="fee-rate"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    value={feeRate}
                    onChange={(e) => {
                      setFeeTouched(true);
                      setFeeRate(Math.max(0, Math.floor(Number(e.target.value) || 0)));
                    }}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="note">Ghi chú nội bộ (khách không thấy)</Label>
                <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="vd: khách hẹn nhận chiều thứ 7" />
              </div>
              <dl className="flex flex-col gap-1 border-t pt-3 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <dt>Tiền hàng</dt>
                  <dd>{formatVnd(totals.subtotal)}</dd>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <dt>Phí cam</dt>
                  <dd>{formatVnd(totals.feeAmount)}</dd>
                </div>
                <div className="flex justify-between text-base font-semibold">
                  <dt>Tổng cộng</dt>
                  <dd className="text-primary">{formatVnd(totals.total)}</dd>
                </div>
              </dl>
            </Card>
          </section>

          {(willRevertStatus || willRevertPayment) && (
            <div className="flex gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="flex flex-col gap-1">
                {willRevertStatus && <p>Đơn đang "Đã soạn xong" sẽ chuyển về "Đang soạn" để soạn thêm món mới.</p>}
                {willRevertPayment && existing && (
                  <p>
                    Đơn đã thu {formatVnd(existing.paidAmount)} → sẽ chuyển "Chưa thu", cần thu thêm <b>{formatVnd(totals.total - existing.paidAmount)}</b>.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 px-4 py-3 backdrop-blur md:bottom-0 md:pl-60">
            <div className="mx-auto flex max-w-3xl items-center gap-3">
              <div className="flex-1">
                <p className="text-xs text-muted-foreground">{totals.quantity} món</p>
                <p className="text-lg font-bold text-primary">{formatVnd(totals.total)}</p>
              </div>
              <Button size="lg" onClick={save} disabled={pending || !cart.length}>
                {pending && <Loader2Icon className="animate-spin" />}
                {existing ? "Lưu thay đổi" : "Tạo đơn"}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
