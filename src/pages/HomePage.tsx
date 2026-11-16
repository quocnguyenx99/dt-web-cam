import { MapPinIcon, ReceiptTextIcon, SearchIcon, ShoppingBagIcon } from "lucide-react";
import { useMemo } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { PublicShell } from "@/components/public/public-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/format";
import { billPath, getMyOrders, usePublicCampaigns, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const [params] = useSearchParams();
  const shop = usePublicShop();
  const campaigns = usePublicCampaigns();
  const myOrders = useMemo(getMyOrders, []);

  // Link tra cứu cũ dạng /?name=…
  const legacyName = params.get("name");
  if (legacyName) return <Navigate to={`/tra-cuu?name=${encodeURIComponent(legacyName)}`} replace />;

  const current = campaigns.data?.[0];
  const open = campaigns.data?.filter((c) => c.isOpen) ?? [];

  return (
    <PublicShell title="Đặt hàng" back={false}>
      <section className="relative overflow-hidden rounded-[2rem] bg-pink px-6 pt-7 pb-6">
        <span aria-hidden className="absolute -top-6 -right-6 size-28 rounded-full bg-lavender" />
        <span aria-hidden className="absolute right-10 bottom-4 size-10 rounded-full bg-butter" />
        <div className="relative">
          {campaigns.isPending ? (
            <Skeleton className="h-16 w-3/4 bg-white/60" />
          ) : current ? (
            <>
              <p className="font-semibold text-accent-foreground">{current.isOpen ? "Đang nhận đơn" : "Đã ngừng nhận đơn"}</p>
              <h1 className="mt-1 font-display text-[2rem] leading-[1.1] font-extrabold">{current.name}</h1>
            </>
          ) : (
            <h1 className="font-display text-[2rem] leading-[1.1] font-extrabold">{shop.data?.shopName}</h1>
          )}
          <p className="mt-3 max-w-[28ch] text-[15px] text-plum/80">Chọn món, đặt hàng rồi gửi ảnh bill vào inbox shop để được xác nhận.</p>
        </div>
      </section>

      <nav className="flex flex-col gap-3">
        {open.length > 0 ? (
          open.map((c) => (
            <Link
              key={c.id}
              to={open.length > 1 ? `/dat-hang?dot=${c.id}` : "/dat-hang"}
              className="flex items-center gap-4 rounded-3xl bg-primary px-5 py-4 text-primary-foreground shadow-[0_4px_0_0_#a8305b] transition active:translate-y-[3px] active:shadow-[0_1px_0_0_#a8305b]"
            >
              <ShoppingBagIcon className="size-7 shrink-0" />
              <span className="flex flex-col">
                <span className="font-display text-xl font-bold">Đặt hàng</span>
                {open.length > 1 && <span className="text-sm opacity-90">{c.name}</span>}
              </span>
            </Link>
          ))
        ) : (
          !campaigns.isPending && (
            <p className="rounded-3xl border-2 border-dashed px-5 py-4 text-center text-muted-foreground">Shop chưa mở nhận đơn. Theo dõi page để biết khi nào mở nhé.</p>
          )
        )}
        <div className="grid grid-cols-2 gap-3">
          <HomeTile to="/tra-cuu" icon={SearchIcon} label="Tra cứu đơn" tone="bg-lavender text-info" />
          <HomeTile to="/nhan-hang" icon={MapPinIcon} label="Nơi nhận hàng tại concert" tone="bg-mint text-success" />
        </div>
      </nav>

      {myOrders.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Đơn bạn đã đặt trên máy này</h2>
          <ul className="flex flex-col gap-2">
            {myOrders.slice(0, 5).map((o) => (
              <li key={o.code}>
                <Link to={billPath(o.code, o.accessKey)} className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 hover:bg-accent">
                  <ReceiptTextIcon className="size-5 text-primary" />
                  <span className="font-display text-lg font-bold">#{o.code}</span>
                  <span className="ml-auto text-sm text-muted-foreground">{formatTime(o.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shop.data?.contactUrl && (
        <a href={shop.data.contactUrl} target="_blank" rel="noreferrer" className="text-center text-sm font-semibold text-primary underline-offset-4 hover:underline">
          Nhắn tin cho shop
        </a>
      )}
    </PublicShell>
  );
}

function HomeTile({ to, icon: Icon, label, tone }: { to: string; icon: typeof SearchIcon; label: string; tone: string }) {
  return (
    <Link to={to} className={cn("flex min-h-28 flex-col justify-between gap-3 rounded-3xl p-4 transition active:scale-[0.98]", tone)}>
      <Icon className="size-6" />
      <span className="font-display text-base leading-tight font-bold text-foreground">{label}</span>
    </Link>
  );
}
