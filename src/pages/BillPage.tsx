import { CameraIcon, HomeIcon, Loader2Icon, MessageCircleIcon, ReceiptTextIcon, SparklesIcon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { isConcertFulfillment } from "@shared/constants";
import { safeHttpUrl } from "@shared/schemas";
import { PublicShell } from "@/components/public/public-shell";
import { Receipt } from "@/components/public/receipt";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { saveBillImage } from "@/lib/bill-image";
import { removeMyOrderIfMatching, shouldPruneBillOrder, useBill, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

const BILL_SAVE_COPY = "Lưu ảnh bill hoặc chụp màn hình rồi gửi vào inbox shop để xác nhận đơn.";

const CONFETTI_PIECES: { x: string; y: string; spin: string; color: string; delay: string }[] = [
  { x: "-26px", y: "-26px", spin: "-28deg", color: "#a8305b", delay: "0ms" },
  { x: "22px", y: "-32px", spin: "38deg", color: "#fff0bf", delay: "40ms" },
  { x: "-14px", y: "-38px", spin: "-16deg", color: "#e6dcff", delay: "70ms" },
  { x: "32px", y: "-18px", spin: "45deg", color: "#ffd6e3", delay: "90ms" },
  { x: "6px", y: "-34px", spin: "18deg", color: "#d3f2e3", delay: "110ms" },
];

export default function BillPage() {
  const code = Number(useParams().code);
  const [params] = useSearchParams();
  const key = params.get("k");
  const hasValidLookup = Number.isInteger(code) && code > 0 && Boolean(key);
  const justPlaced = (useLocation().state as { justPlaced?: boolean } | null)?.justPlaced === true;
  const bill = useBill(code, key);
  const shop = usePublicShop().data;
  const contactUrl = safeHttpUrl(shop?.contactUrl);
  const receiptRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (key && bill.isError && shouldPruneBillOrder(code, key, bill.error)) {
      removeMyOrderIfMatching(code, key);
    }
  }, [code, key, bill.isError, bill.error]);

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
      {bill.isPending && hasValidLookup ? (
        <Skeleton className="h-[32rem] rounded-3xl" />
      ) : !bill.data ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-pink text-foreground" aria-hidden="true">
            <ReceiptTextIcon className="size-7" />
          </span>
          <p className="font-display text-xl font-extrabold text-foreground">Không mở được bill này</p>
          <p className="font-medium text-[var(--reading-muted)]">Link có thể bị thiếu. Bạn tra cứu bằng số đơn và tên social nhé.</p>
          <Button asChild className="min-h-11 bg-[var(--action-strong)] font-bold text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950]">
            <Link to={`/tra-cuu?code=${code || ""}`}>Tra cứu đơn</Link>
          </Button>
        </div>
      ) : (
        <>
          {justPlaced && (
            <div className="profile-enter relative flex items-center gap-3 rounded-[24px] border border-border bg-pink px-4 py-3.5">
              <div className="relative shrink-0">
                <span
                  aria-hidden="true"
                  className="profile-settle flex size-14 items-center justify-center rounded-full border-2 border-white bg-[#fff2f6] text-[var(--action-strong)] shadow-[0_3px_0_#a8305b19]"
                >
                  <SparklesIcon className="size-7" />
                </span>
                <div className="success-confetti absolute inset-0 flex items-center justify-center" aria-hidden="true">
                  {CONFETTI_PIECES.map((piece, i) => (
                    <span
                      key={i}
                      style={
                        {
                          "--piece-x": piece.x,
                          "--piece-y": piece.y,
                          "--piece-spin": piece.spin,
                          backgroundColor: piece.color,
                          animationDelay: piece.delay,
                        } as CSSProperties
                      }
                      className="absolute size-2 rounded-xs border border-plum/15"
                    />
                  ))}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-2xl leading-tight font-extrabold text-foreground">Đặt hàng xong rồi!</h1>
                <p className="mt-0.5 text-xs font-medium leading-relaxed text-[var(--reading-muted)]">{BILL_SAVE_COPY}</p>
              </div>
            </div>
          )}
          {!justPlaced && bill.data.status === "pending" && !bill.data.cancelled && (
            <p className="rounded-2xl bg-butter px-4 py-3 text-center text-sm font-semibold text-foreground">
              Shop chưa xác nhận đơn này. Bạn đã gửi ảnh bill vào inbox chưa?
            </p>
          )}
          {bill.data.status === "ready" && !bill.data.cancelled && (
            <div className="rounded-2xl bg-mint px-4 py-3 text-center">
              <p className="font-display text-lg font-extrabold text-success">Hàng của bạn đã đủ!</p>
              <p className="text-sm font-medium text-foreground">{shop?.contactNote ?? "Nhắn shop để hẹn giờ nhận hàng nhé."}</p>
              {isConcertFulfillment(bill.data.fulfillment) && (
                <Link to="/nhan-hang" className="mt-1 inline-block text-sm font-bold text-success underline underline-offset-4">
                  Xem nơi nhận hàng tại concert
                </Link>
              )}
            </div>
          )}

          <div className="drop-shadow-[0_10px_18px_rgba(217,74,123,0.16)]">
            <Receipt ref={receiptRef} order={bill.data} shop={shop} className={cn(justPlaced && "animate-receipt-print")} />
          </div>

          <div className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex flex-col gap-2">
            <Button
              size="lg"
              onClick={save}
              disabled={saving}
              className="min-h-12 w-full rounded-2xl bg-[var(--action-strong)] font-bold text-white shadow-[0_3px_0_0_var(--action-edge)] hover:bg-[#952950] active:shadow-[0_1px_0_0_var(--action-edge)]"
            >
              {saving ? <Loader2Icon className="animate-spin" /> : <CameraIcon />}
              Lưu ảnh bill
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {contactUrl && (
              <Button asChild variant="outline" className="min-h-11 font-bold text-foreground">
                <a href={contactUrl} target="_blank" rel="noreferrer">
                  <MessageCircleIcon /> Nhắn shop
                </a>
              </Button>
            )}
            <Button asChild variant="outline" className={cn("min-h-11 font-bold text-foreground", !contactUrl && "col-span-2")}>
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
