import { useQueryClient } from "@tanstack/react-query";
import { BarChart3Icon, ClipboardListIcon, LogOutIcon, PackageIcon, PlusIcon, SettingsIcon, UsersIcon } from "lucide-react";
import { Suspense, useEffect } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getActor } from "@/lib/actor";
import { api, setUnauthorizedHandler } from "@/lib/api";
import { useAuth, useOrderCounts, useSettings } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function AdminLayout() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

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

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    qc.clear();
    navigate("/admin/login", { replace: true });
  }

  return (
    <div className="min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0 md:pl-56">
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
  { to: "/admin/products", label: "Sản phẩm", icon: PackageIcon },
  { to: "/admin/customers", label: "Khách", icon: UsersIcon },
  { to: "/admin/stats", label: "Tổng kết", icon: BarChart3Icon },
];

function useShopName() {
  return useSettings().data?.shopName ?? "Quản trị";
}

function MobileHeader({ onLogout }: { onLogout: () => void }) {
  const shopName = useShopName();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur md:hidden">
      <Link to="/admin" className="font-bold">
        {shopName}
      </Link>
      <div className="flex items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">{getActor()}</span>
        <Button asChild variant="ghost" size="icon-sm" aria-label="Cài đặt">
          <Link to="/admin/settings">
            <SettingsIcon />
          </Link>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onLogout} aria-label="Đăng xuất">
          <LogOutIcon />
        </Button>
      </div>
    </header>
  );
}

function Sidebar({ onLogout }: { onLogout: () => void }) {
  const shopName = useShopName();
  const counts = useOrderCounts().data;
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col gap-1 border-r bg-card p-3 md:flex">
      <Link to="/admin" className="mb-3 px-3 py-2 text-lg font-bold">
        {shopName}
      </Link>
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
            cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent", isActive && "bg-accent text-accent-foreground")
          }
        >
          <item.icon className="size-4" />
          {item.label}
          {item.end && counts && counts.preparing > 0 && (
            <span className="ml-auto rounded-full bg-primary px-2 text-xs text-primary-foreground">{counts.preparing}</span>
          )}
        </NavLink>
      ))}
      <NavLink
        to="/admin/settings"
        className={({ isActive }) => cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent", isActive && "bg-accent")}
      >
        <SettingsIcon className="size-4" /> Cài đặt
      </NavLink>
      <div className="mt-auto flex items-center justify-between px-3 text-xs text-muted-foreground">
        <span>{getActor() ?? ""}</span>
        <Button variant="ghost" size="sm" onClick={onLogout}>
          <LogOutIcon /> Đăng xuất
        </Button>
      </div>
    </aside>
  );
}

function BottomNav() {
  const counts = useOrderCounts().data;
  const items = [NAV[0], NAV[1], null, NAV[2], NAV[3]];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {items.map((item) =>
        item ? (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground", isActive && "text-primary")
            }
          >
            <item.icon className="size-5" />
            {item.label}
            {item.end && counts && counts.preparing > 0 && (
              <span className="absolute top-2 left-1/2 ml-2 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{counts.preparing}</span>
            )}
          </NavLink>
        ) : (
          <div key="new" className="flex items-center justify-center">
            <Link
              to="/admin/orders/new"
              aria-label="Tạo đơn"
              className="-mt-6 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background active:scale-95"
            >
              <PlusIcon className="size-7" />
            </Link>
          </div>
        ),
      )}
    </nav>
  );
}
