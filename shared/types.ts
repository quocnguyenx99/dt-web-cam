import type { FeeMode, OrderStatus, PaymentMethod, PaymentStatus, Platform } from "./constants";

export interface Product {
  id: number;
  name: string;
  collection: string | null;
  variant: string | null;
  price: number;
  imageKey: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Customer {
  id: number;
  socialName: string;
  platform: Platform | null;
  note: string | null;
  createdAt: number;
}

export interface OrderItem {
  id: number;
  productId: number | null;
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  addedAt: number;
}

export interface OrderSummary {
  id: number;
  code: string;
  customerId: number;
  socialName: string;
  status: OrderStatus;
  cancelledAt: number | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  feeMode: FeeMode;
  feeRate: number;
  feeAmount: number;
  subtotal: number;
  total: number;
  itemCount: number;
  noteInternal: string | null;
  createdAt: number;
  readyAt: number | null;
  deliveredAt: number | null;
  paidAt: number | null;
  updatedAt: number;
}

export interface OrderEvent {
  id: number;
  action: string;
  fromValue: string | null;
  toValue: string | null;
  actor: string | null;
  createdAt: number;
}

export interface OrderDetail extends OrderSummary {
  items: OrderItem[];
  customer: Customer;
  events: OrderEvent[];
}

export interface OrderWithItems extends OrderSummary {
  items: OrderItem[];
}

export interface CustomerWithOpenOrders extends Customer {
  openOrders: OrderSummary[];
  orderCount: number;
}

/** Dữ liệu trang khách tra cứu – không có ghi chú nội bộ. */
export interface PublicOrder {
  code: string;
  status: OrderStatus;
  cancelled: boolean;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  feeAmount: number;
  subtotal: number;
  total: number;
  createdAt: number;
  readyAt: number | null;
  deliveredAt: number | null;
  items: { name: string; imageKey: string | null; unitPrice: number; quantity: number; lineTotal: number }[];
}

export interface PublicLookupResult {
  socialName: string;
  orders: PublicOrder[];
}

export interface PublicShopInfo {
  shopName: string;
  contactUrl: string | null;
  contactNote: string | null;
}

export interface Stats {
  orderCount: number;
  byStatus: Record<OrderStatus, number>;
  cancelled: number;
  subtotal: number;
  feeAmount: number;
  total: number;
  paidCash: number;
  paidTransfer: number;
  unpaid: number;
  unpaidCount: number;
}

export interface UpdateOrderResult {
  order: OrderDetail;
  /** đơn bị lùi từ "Đã soạn xong" về "Đang soạn" do thêm món */
  revertedToPreparing: boolean;
  /** đơn đã thu tiền, tổng tăng → chuyển về Chưa thu; số tiền cần thu thêm */
  revertedToUnpaid: boolean;
  extraToCollect: number;
}
