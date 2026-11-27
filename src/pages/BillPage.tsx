import { CameraIcon, HomeIcon, Loader2Icon, MessageCircleIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { isConcertFulfillment } from "@shared/constants";
import { PublicShell } from "@/components/public/public-shell";
import { Receipt } from "@/components/public/receipt";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { saveBillImage } from "@/lib/bill-image";
import { useBill, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

const BILL_SAVE_COPY = "Lưu ảnh bill hoặc chụp màn hình rồi gửi vào inbox shop để xác nhận đơn.";

export default function BillPage() {
  const code = Number(useParams().code);
  const [params] = useSearchParams();
  const justPlaced = (useLocation().state as { justPlaced?: boolean } | null)?.justPlaced === true;
  const bill = useBill(code, params.get("k"));
  const shop = usePublicShop().data;
  const receiptRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!receiptRef.current) return;
    setSaving(true);
    try {
      const result = await saveBillImage(receiptRef.current, `bill-${code}.png`);
      if (result === "downloaded") toast.success(BILL_SAVE_COPY);
    } catch (err) {
      toast.error(`${errorMessage(err)}. Bạn chụp màn hình bill giúp shop nhé.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <PublicShell title={`Bill #${code}`}>
      {bill.isPending && params.get("k") ? (
        <Skeleton className="h-[32rem] rounded-3xl" />
      ) : !bill.data ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="font-display text-xl font-bold">Không mở được bill này</p>
          <p className="text-muted-foreground">Link có thể bị thiếu. Bạn tra cứu bằng số đơn và tên social nhé.</p>
          <Button asChild>
            <Link to={`/tra-cuu?code=${code || ""}`}>Tra cứu đơn</Link>
          </Button>
        </div>
      ) : (
        <>
          {justPlaced && (
            <div className="text-center">
              <h1 className="font-display text-2xl font-extrabold">Đặt hàng xong rồi!</h1>
              <p className="text-muted-foreground">{BILL_SAVE_COPY}</p>
            </div>
          )}
          {!justPlaced && bill.data.status === "pending" && !bill.data.cancelled && (
            <p className="rounded-2xl bg-butter px-4 py-3 text-center text-sm font-medium">Shop chưa xác nhận đơn này. Bạn đã gửi ảnh bill vào inbox chưa?</p>
          )}
          {bill.data.status === "ready" && !bill.data.cancelled && (
            <div className="rounded-2xl bg-mint px-4 py-3 text-center">
              <p className="font-display text-lg font-bold text-success">Hàng của bạn đã đủ!</p>
              <p className="text-sm">{shop?.contactNote ?? "Nhắn shop để hẹn giờ nhận hàng nhé."}</p>
              {isConcertFulfillment(bill.data.fulfillment) && (
                <Link to="/nhan-hang" className="mt-1 inline-block text-sm font-semibold text-success underline underline-offset-4">
                  Xem nơi nhận hàng tại concert
                </Link>
              )}
            </div>
          )}

          <div className="drop-shadow-[0_10px_18px_rgba(217,74,123,0.16)]">
            <Receipt ref={receiptRef} order={bill.data} shop={shop} className={cn(justPlaced && "animate-receipt-print")} />
          </div>

          <div className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex flex-col gap-2">
            <Button size="lg" onClick={save} disabled={saving} className="w-full">
              {saving ? <Loader2Icon className="animate-spin" /> : <CameraIcon />}
              Lưu ảnh bill
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {shop?.contactUrl && (
              <Button asChild variant="outline">
                <a href={shop.contactUrl} target="_blank" rel="noreferrer">
                  <MessageCircleIcon /> Nhắn shop
                </a>
              </Button>
            )}
            <Button asChild variant="outline" className={cn(!shop?.contactUrl && "col-span-2")}>
              <Link to="/">
                <HomeIcon /> Về trang chủ
              </Link>
            </Button>
          </div>
        </>
      )}
    </PublicShell>
  );
}
