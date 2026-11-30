import "@fontsource/baloo-2/600.css";
import "@fontsource/baloo-2/700.css";
import "@fontsource/baloo-2/800.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, useRouteError } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import HomePage from "@/pages/HomePage";

const CHUNK_RELOAD_KEY = "pickmerch_chunk_reload_at";
const CHUNK_RELOAD_COOLDOWN_MS = 10_000;

function tryReloadOnceForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
    const now = Date.now();
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

window.addEventListener("vite:preloadError", (event) => {
  if (tryReloadOnceForNewVersion()) {
    event.preventDefault();
  }
});

function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const name = error instanceof Error ? error.name : "";
  return (
    name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Loading (?:CSS )?chunk/i.test(msg)
  );
}

function RouteErrorFallback() {
  const error = useRouteError();
  const isChunkError = isChunkLoadError(error);

  useEffect(() => {
    if (isChunkError) {
      tryReloadOnceForNewVersion();
    }
  }, [isChunkError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="font-display text-xl font-bold text-foreground">
          {isChunkError ? "Trang vừa được cập nhật, đang tải lại…" : "Đã có lỗi xảy ra"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isChunkError
            ? "Nếu trang chưa tự tải lại sau vài giây, vui lòng bấm nút bên dưới."
            : "Không thể hiển thị trang lúc này. Vui lòng thử tải lại."}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          Tải lại trang
        </button>
      </div>
    </div>
  );
}

const OrderPage = lazy(() => import("@/pages/OrderPage"));
const BillPage = lazy(() => import("@/pages/BillPage"));
const TrackPage = lazy(() => import("@/pages/TrackPage"));
const PickupPage = lazy(() => import("@/pages/PickupPage"));

// Trang admin tách bundle riêng để trang của khách tải nhanh
const AdminLayout = lazy(() => import("@/pages/admin/AdminLayout"));
const LoginPage = lazy(() => import("@/pages/admin/LoginPage"));
const OrdersPage = lazy(() => import("@/pages/admin/OrdersPage"));
const OrderFormPage = lazy(() => import("@/pages/admin/OrderFormPage"));
const OrderDetailPage = lazy(() => import("@/pages/admin/OrderDetailPage"));
const ProductsPage = lazy(() => import("@/pages/admin/ProductsPage"));
const CustomersPage = lazy(() => import("@/pages/admin/CustomersPage"));
const CustomerDetailPage = lazy(() => import("@/pages/admin/CustomerDetailPage"));
const StatsPage = lazy(() => import("@/pages/admin/StatsPage"));
const StockPage = lazy(() => import("@/pages/admin/StockPage"));
const CampaignsPage = lazy(() => import("@/pages/admin/CampaignsPage"));
const SettingsPage = lazy(() => import("@/pages/admin/SettingsPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

const router = createBrowserRouter([
  {
    errorElement: <RouteErrorFallback />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/dat-hang", element: <OrderPage /> },
      { path: "/don/:code", element: <BillPage /> },
      { path: "/tra-cuu", element: <TrackPage /> },
      { path: "/nhan-hang", element: <PickupPage /> },
      { path: "/admin/login", element: <LoginPage /> },
      {
        path: "/admin",
        element: <AdminLayout />,
        children: [
          { index: true, element: <OrdersPage /> },
          { path: "orders/new", element: <OrderFormPage /> },
          { path: "orders/:id", element: <OrderDetailPage /> },
          { path: "orders/:id/edit", element: <OrderFormPage /> },
          { path: "products", element: <ProductsPage /> },
          { path: "customers", element: <CustomersPage /> },
          { path: "customers/:id", element: <CustomerDetailPage /> },
          { path: "stock", element: <StockPage /> },
          { path: "campaigns", element: <CampaignsPage /> },
          { path: "stats", element: <StatsPage /> },
          { path: "settings", element: <SettingsPage /> },
        ],
      },
      { path: "*", element: <HomePage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}>
        <RouterProvider router={router} />
      </Suspense>
      <Toaster position="top-center" richColors closeButton />
    </QueryClientProvider>
  </StrictMode>,
);
