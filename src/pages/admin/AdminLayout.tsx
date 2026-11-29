import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3Icon,
  BoxesIcon,
  CalendarHeartIcon,
  ClipboardListIcon,
  LogOutIcon,
  PackageIcon,
  PlusIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react";
import { Suspense, useEffect } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getActor } from "@/lib/actor";
import { api, setUnauthorizedHandler } from "@/lib/api";
import { setCurrentCampaignId, useCurrentCampaign } from "@/lib/campaign";
import { useAuth, useOrderCounts, useSettings } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function AdminLayout() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { campaigns, isPending: campaignsPending } = useCurrentCampaign();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.setQueryData(["auth"], { authenticated: false });
    });
    return () => setUnauthorizedHandler(null);
  }, [qc]);

  if (auth.isPending) return <Skeleton className="m-4 h-40" />;
  if (!auth.data?.authenticated) {
    return <Navigate to={`/admin/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  // Chưa có đợt nào → phải tạo đợt trước khi thêm món / đơn
  if (!campaignsPending && !campaigns.length && location.pathname !== "/admin/campaigns" && location.pathname !== "/admin/settings") {
    return <Navigate to="/admin/campaigns" replace />;
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    qc.clear();
    navigate("/admin/login", { replace: true });
  }

  return (
    <div className="admin-shell min-h-dvh pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0 md:pl-60">
      <Sidebar onLogout={logout} />
      <MobileHeader onLogout={logout} />
      <main className="mx-auto max-w-3xl px-4 py-4">
        <Suspense fallback={<Skeleton className="h-40" />}>
          <Outlet />
        </Suspense>
      </main>
      <BottomNav />
    </div>
  );
}

const NAV = [
  { to: "/admin", label: "Đơn hàng", icon: ClipboardListIcon, end: true },
  { to: "/admin/stock", label: "Số lượng", icon: BoxesIcon },
  { to: "/admin/products", label: "Sản phẩm", icon: PackageIcon },
  { to: "/admin/customers", label: "Khách", icon: UsersIcon },
  { to: "/admin/stats", label: "Tổng kết", icon: BarChart3Icon },
  { to: "/admin/campaigns", label: "Đợt bán", icon: CalendarHeartIcon },
];

function useShopName() {
  return useSettings().data?.shopName ?? "Quản trị";
}

function CampaignSwitcher({ className }: { className?: string }) {
  const { campaign, campaigns } = useCurrentCampaign();
  if (!campaigns.length) return null;
  return (
    <NativeSelect
      aria-label="Đợt đang làm việc"
      value={campaign?.id ?? ""}
      onChange={(e) => setCurrentCampaignId(Number(e.target.value))}
      className={cn("h-10 bg-pink/60 font-bold text-foreground", className)}
    >
      {campaigns.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.isOpen ? "" : " (đã đóng)"}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Số đơn khách mới đặt cần xác nhận. */
function usePendingCount() {
  const { campaign } = useCurrentCampaign();
  return useOrderCounts(campaign?.id).data?.pending ?? 0;
}

function MobileHeader({ onLogout }: { onLogout: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:hidden">
      <CampaignSwitcher className="min-w-0 flex-1" />
      <Button asChild variant="ghost" size="icon-sm" aria-label="Tổng kết">
        <Link to="/admin/stats">
          <BarChart3Icon />
        </Link>
      </Button>
      <Button asChild variant="ghost" size="icon-sm" aria-label="Đợt bán">
        <Link to="/admin/campaigns">
          <CalendarHeartIcon />
        </Link>
      </Button>
      <Button asChild variant="ghost" size="icon-sm" aria-label="Cài đặt">
        <Link to="/admin/settings">
          <SettingsIcon />
        </Link>
      </Button>
      <Button asChild={false} variant="ghost" size="icon-sm" onClick={onLogout} aria-label="Đăng xuất">
        <LogOutIcon />
      </Button>
    </header>
  );
}

function Sidebar({ onLogout }: { onLogout: () => void }) {
  const shopName = useShopName();
  const pending = usePendingCount();
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-1 border-r bg-card p-3 md:flex">
      <Link to="/admin" className="mb-2 flex items-center gap-2 px-2 py-2">
        <img src="/icon.svg" alt="" className="size-8 rounded-xl" />
        <span className="truncate font-display text-lg font-extrabold text-foreground">{shopName}</span>
      </Link>
      <CampaignSwitcher className="mb-2" />
      <Button asChild className="mb-3">
        <Link to="/admin/orders/new">
          <PlusIcon /> Tạo đơn
        </Link>
      </Button>
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cn("flex items-center gap-3 rounded-full px-3 py-2 text-sm font-bold text-foreground hover:bg-accent", isActive && "bg-pink text-foreground")
          }
        >
          <item.icon className="size-4" />
          {item.label}
          {item.end && pending > 0 && <span className="ml-auto rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">{pending}</span>}
        </NavLink>
      ))}
      <NavLink
        to="/admin/settings"
        className={({ isActive }) => cn("flex items-center gap-3 rounded-full px-3 py-2 text-sm font-bold text-foreground hover:bg-accent", isActive && "bg-pink text-foreground")}
      >
        <SettingsIcon className="size-4" /> Cài đặt
      </NavLink>
      <div className="mt-auto flex items-center justify-between px-3 text-xs font-medium text-muted-foreground">
        <span>{getActor() ?? ""}</span>
        <Button variant="ghost" size="sm" onClick={onLogout}>
          <LogOutIcon /> Đăng xuất
        </Button>
      </div>
    </aside>
  );
}

function BottomNav() {
  const pending = usePendingCount();
  const items = [NAV[0], NAV[1], null, NAV[2], NAV[3]];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {items.map((item) =>
        item ? (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-bold text-muted-foreground", isActive && "text-primary")
            }
          >
            <item.icon className="size-5" />
            {item.label}
            {item.end && pending > 0 && (
              <span className="absolute top-2 left-1/2 ml-2 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{pending}</span>
            )}
          </NavLink>
        ) : (
          <div key="new" className="flex items-center justify-center">
            <Link
              to="/admin/orders/new"
              aria-label="Tạo đơn"
              className="-mt-6 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_0_0_#a8305b] ring-4 ring-background active:translate-y-[2px]"
            >
              <PlusIcon className="size-7" />
            </Link>
          </div>
        ),
      )}
    </nav>
  );
}
