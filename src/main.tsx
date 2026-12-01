import "@fontsource/baloo-2/600.css";
import "@fontsource/baloo-2/700.css";
import "@fontsource/baloo-2/800.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, useRouteError } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import { createRouteRecoveryController, formatRouteErrorMessage, isChunkLoadError } from "@/lib/route-recovery";
import HomePage from "@/pages/HomePage";

const routeRecovery = createRouteRecoveryController();

window.addEventListener("vite:preloadError", (event) => {
  const payload = (event as Event & { payload?: unknown }).payload;
  console.error("[pickmerch] vite:preloadError", payload);
  // Không gọi event.preventDefault(): nếu chặn rethrow, __vitePreload trả undefined
  // khiến React.lazy ném TypeError đọc thuộc tính 'default' thay vì lỗi chunk thật.
  routeRecovery.tryAutoReload();
});

function RouteErrorFallback() {
  const error = useRouteError();
  const isChunkError = isChunkLoadError(error);
  const errorDetail = formatRouteErrorMessage(error);
  const [autoReloading, setAutoReloading] = useState(() => routeRecovery.isReloadInFlight());
  const [manualReloading, setManualReloading] = useState(false);

  useEffect(() => {
    console.error("[pickmerch] RouteErrorFallback", error);
    if (routeRecovery.tryAutoReload()) {
      setAutoReloading(true);
    }
  }, [error]);

  function handleManualReload() {
    setManualReloading(true);
    void routeRecovery.forceReload();
  }

  const reloading = autoReloading || manualReloading;
  const heading = isChunkError
    ? "Trang vừa được cập nhật, đang tải lại…"
    : reloading
      ? "Đang tải lại trang…"
      : "Đã có lỗi xảy ra";
  const description =
    isChunkError || reloading
      ? "Nếu trang chưa tự tải lại sau vài giây, vui lòng bấm nút bên dưới."
      : "Không thể hiển thị trang lúc này. Vui lòng thử tải lại.";

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="font-display text-xl font-bold text-foreground">{heading}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        <button
          type="button"
          disabled={manualReloading}
          onClick={handleManualReload}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {manualReloading ? "Đang tải lại…" : "Tải lại trang"}
        </button>
        {errorDetail && (
          <p className="mt-4 break-words text-xs text-muted-foreground/75" data-testid="route-error-detail">
            Chi tiết lỗi: {errorDetail}
          </p>
        )}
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
