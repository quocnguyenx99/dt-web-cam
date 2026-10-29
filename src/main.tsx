import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import LookupPage from "@/pages/LookupPage";

// Trang admin tách bundle riêng để trang tra cứu của khách tải nhanh
const AdminLayout = lazy(() => import("@/pages/admin/AdminLayout"));
const LoginPage = lazy(() => import("@/pages/admin/LoginPage"));
const OrdersPage = lazy(() => import("@/pages/admin/OrdersPage"));
const OrderFormPage = lazy(() => import("@/pages/admin/OrderFormPage"));
const OrderDetailPage = lazy(() => import("@/pages/admin/OrderDetailPage"));
const ProductsPage = lazy(() => import("@/pages/admin/ProductsPage"));
const CustomersPage = lazy(() => import("@/pages/admin/CustomersPage"));
const CustomerDetailPage = lazy(() => import("@/pages/admin/CustomerDetailPage"));
const StatsPage = lazy(() => import("@/pages/admin/StatsPage"));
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
  { path: "/", element: <LookupPage /> },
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
      { path: "stats", element: <StatsPage /> },
      { path: "settings", element: <SettingsPage /> },
    ],
  },
  { path: "*", element: <LookupPage /> },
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
