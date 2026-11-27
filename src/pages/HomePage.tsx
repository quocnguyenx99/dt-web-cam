import { MapPinIcon, ReceiptTextIcon, SearchIcon, ShoppingBagIcon } from "lucide-react";
import { useMemo } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { PublicShell } from "@/components/public/public-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/format";
import { billPath, getMyOrders, usePublicCampaigns, usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

const DEFAULT_HANDLE_URL = "https://www.threads.com/@raspberrycardinal";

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
  const profileUrl = shop.isPending ? DEFAULT_HANDLE_URL : (shop.data?.contactUrl ?? null);

  return (
    <PublicShell title="Đặt hàng" back={false}>
      <section
        aria-labelledby="profile-name"
        className="profile-enter relative isolate grid gap-[13px] overflow-hidden rounded-[32px] bg-pink p-4 min-[360px]:p-5"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -top-10 -right-[35px] -z-10 size-[151px] rounded-full bg-lavender" />
        <span aria-hidden="true" className="pointer-events-none absolute right-[21px] bottom-[15px] -z-10 size-[23px] rounded-full bg-butter" />

        {campaigns.isPending ? (
          <Skeleton className="h-6 w-48 justify-self-start rounded-full bg-white/65" />
        ) : current ? (
          <p className="inline-flex items-center gap-1.5 justify-self-start rounded-full bg-[#fff2f6] px-[9px] py-1 text-[11px] font-semibold text-[var(--profile-ink)]">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[var(--action-strong)]" />
            <span>{current.isOpen ? `Đang nhận đơn · ${current.name}` : `Đã ngừng nhận đơn · ${current.name}`}</span>
          </p>
        ) : null}

        <div className="grid grid-cols-[minmax(0,1fr)_62px] items-center gap-2 min-[360px]:grid-cols-[minmax(0,1fr)_78px]">
          <div className="min-w-0">
            <h1
              id="profile-name"
              className="font-display text-[40px] leading-[1.08] font-extrabold tracking-[-0.045em] text-plum min-[360px]:text-[46px]"
            >
              Nirvana
            </h1>
            {profileUrl ? (
              <a
                href={profileUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 inline-block font-semibold text-[var(--profile-ink)] underline underline-offset-2 [overflow-wrap:anywhere]"
              >
                @raspberrycardinal
              </a>
            ) : (
              <span className="mt-0.5 inline-block font-semibold text-[var(--profile-ink)] [overflow-wrap:anywhere]">@raspberrycardinal</span>
            )}
          </div>
          <img
            src="/brand/bunny-avatar.svg"
            alt=""
            width={78}
            height={78}
            className="profile-settle size-[62px] rounded-full border-2 border-[#fff6fb] shadow-[0_3px_0_#a8305b19] min-[360px]:size-[78px]"
          />
        </div>

        <p className="text-[13px] leading-[1.6] text-plum">
          hẹn gặp lại ở concert tiếp theo nha
          <br />
          K liên quan bất cứ ekip, brand nào 🐳
          <br />
          K nhận cọc
        </p>

        <span className="justify-self-start rounded-full bg-lavender px-[9px] py-1 text-[11px] font-semibold text-[#4e328a]">ATV NCG</span>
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
            {myOrders.slice(0, 5).map((o) => (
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
