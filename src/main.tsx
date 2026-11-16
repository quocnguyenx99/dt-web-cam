import "@fontsource/baloo-2/600.css";
import "@fontsource/baloo-2/700.css";
import "@fontsource/baloo-2/800.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import HomePage from "@/pages/HomePage";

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
