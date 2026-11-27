import { MapPinIcon, ReceiptTextIcon, SearchIcon, ShoppingBagIcon } from "lucide-react";
import { Link, Navigate, useSearchParams } from "react-router";
import { PublicShell } from "@/components/public/public-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/format";
import { billPath, MAX_HOME_SAVED_ORDERS, usePublicCampaigns, usePublicShop, useVerifiedMyOrders } from "@/lib/public-api";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const [params] = useSearchParams();
  const shop = usePublicShop();
  const campaigns = usePublicCampaigns();
  const verifiedOrders = useVerifiedMyOrders();
  const myOrders = verifiedOrders.data ?? [];

  // Link tra cứu cũ dạng /?name=…
  const legacyName = params.get("name");
  if (legacyName) return <Navigate to={`/tra-cuu?name=${encodeURIComponent(legacyName)}`} replace />;

  const current = campaigns.data?.[0];
  const open = campaigns.data?.filter((c) => c.isOpen) ?? [];

  return (
    <PublicShell title="Đặt hàng" back={false}>
      <section aria-label="Hồ sơ shop" className="profile-enter flex flex-col gap-2.5 rounded-[28px] bg-pink p-3 min-[360px]:p-3.5">
        {campaigns.isPending ? (
          <Skeleton className="h-6 w-48 rounded-full bg-white/65" />
        ) : current ? (
          <p className="inline-flex items-center gap-1.5 self-start rounded-full bg-[#fff2f6] px-2.5 py-1 text-[11px] font-semibold text-[var(--profile-ink)]">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[var(--action-strong)]" />
            <span>{current.isOpen ? `Đang nhận đơn · ${current.name}` : `Đã ngừng nhận đơn · ${current.name}`}</span>
          </p>
        ) : null}

        <figure className="overflow-hidden rounded-[20px] bg-[#0e0e0e]">
          <img
            src="/brand/profile-hero.png"
            alt="Trang Threads Nirvana (@raspberrycardinal): hẹn gặp lại ở concert tiếp theo nha, K liên quan bất cứ ekip, brand nào, K nhận cọc, ATV NCG"
            width={1080}
            height={487}
            className="block h-auto w-full"
          />
        </figure>
      </section>

      <nav className="flex flex-col gap-3">
        {open.length > 0 ? (
          open.map((c) => (
            <Link
              key={c.id}
              to={open.length > 1 ? `/dat-hang?dot=${c.id}` : "/dat-hang"}
              className="flex min-h-[46px] items-center justify-center gap-2.5 rounded-2xl bg-[var(--action-strong)] px-5 py-3.5 text-white shadow-[0_3px_0_0_var(--action-edge)] transition hover:bg-[#952950] active:translate-y-[2px] active:shadow-[0_1px_0_0_var(--action-edge)]"
            >
              <ShoppingBagIcon className="size-5 shrink-0" />
              <span className="flex flex-col text-left">
                <span className="font-display text-lg leading-tight font-bold">Đặt hàng</span>
                {open.length > 1 && <span className="text-xs opacity-90">{c.name}</span>}
              </span>
            </Link>
          ))
        ) : (
          !campaigns.isPending && (
            <p className="rounded-3xl border-2 border-dashed px-5 py-4 text-center text-[var(--reading-muted)]">
              Shop chưa mở nhận đơn. Theo dõi page để biết khi nào mở nhé.
            </p>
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
            {myOrders.slice(0, MAX_HOME_SAVED_ORDERS).map((o) => (
              <li key={o.code}>
                <Link to={billPath(o.code, o.accessKey)} className="flex min-h-12 items-center gap-3 rounded-2xl border bg-card px-4 py-3 hover:bg-accent">
                  <ReceiptTextIcon className="size-5 text-[var(--action-strong)]" />
                  <span className="font-display text-lg font-bold">#{o.code}</span>
                  <span className="ml-auto text-sm text-[var(--reading-muted)]">{formatTime(o.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shop.data?.contactUrl && (
        <a
          href={shop.data.contactUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center justify-center self-center px-3 text-center text-sm font-semibold text-[var(--profile-ink)] underline-offset-4 hover:underline"
        >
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
