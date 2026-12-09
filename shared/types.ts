import type {
  FeeMode,
  Fulfillment,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Platform,
  ProductKind,
} from "./constants";

export interface CampaignPickupPhoto {
  id: number;
  campaignId: number;
  imageKey: string;
  caption: string | null;
  sortOrder: number;
  createdAt: number;
}

export interface Campaign {
  id: number;
  name: string;
  isOpen: boolean;
  pickupNote: string | null;
  pickupTimeNote: string | null;
  pickupImageKey: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  pickupMapsUrl: string | null;
  pickupPhotos: CampaignPickupPhoto[];
  createdAt: number;
  updatedAt: number;
}

export interface CampaignWithCounts extends Campaign {
  productCount: number;
  orderCount: number;
}

export interface Product {
  id: number;
  campaignId: number;
  name: string;
  kind: ProductKind;
  collection: string | null;
  variant: string | null;
  price: number;
  imageKey: string | null;
  isActive: boolean;
  soldOut: boolean;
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
  productKind: ProductKind;
  name: string;
  imageKey: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  addedAt: number;
}

export interface OrderItemPreview {
  name: string;
  quantity: number;
  productKind: ProductKind;
}

export interface OrderSummary {
  id: number;
  /** Số đơn hiển thị (#27) */
  code: number;
  accessKey: string;
  campaignId: number;
  customerId: number;
  socialName: string;
  source: OrderSource;
  status: OrderStatus;
  cancelledAt: number | null;
  fulfillment: Fulfillment;
  recipientName: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  shippingFee: number | null;
  customerNote: string | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  feeMode: FeeMode;
  feeRate: number;
  feeAmount: number;
  discountAmount: number;
  subtotal: number;
  total: number;
  itemCount: number;
  noteInternal: string | null;
  createdAt: number;
  confirmedAt: number | null;
  readyAt: number | null;
  deliveredAt: number | null;
  paidAt: number | null;
  updatedAt: number;
  /** Chỉ có ở danh sách đơn admin: tóm tắt món để xem nhanh. */
  itemsPreview?: OrderItemPreview[];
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

export interface CustomerWithOpenOrders extends Customer {
  openOrders: OrderSummary[];
  orderCount: number;
}

/** Dữ liệu trang khách xem – không có ghi chú nội bộ, SĐT/địa chỉ đã che bớt. */
export interface PublicOrder {
  code: number;
  campaignName: string;
  socialName: string;
  status: OrderStatus;
  cancelled: boolean;
  fulfillment: Fulfillment;
  recipientName: string | null;
  recipientPhoneMasked: string | null;
  recipientAddressMasked: string | null;
  customerNote: string | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  feeAmount: number;
  discountAmount: number;
  shippingFee: number | null;
  subtotal: number;
  total: number;
  createdAt: number;
  confirmedAt: number | null;
  readyAt: number | null;
  deliveredAt: number | null;
  cancelledAt: number | null;
  items: { name: string; imageKey: string | null; unitPrice: number; quantity: number; lineTotal: number }[];
}

/** Tóm tắt tối thiểu khi tra cứu theo social name — không lộ PII hay accessKey. */
export interface PublicLookupOrder {
  code: number;
  status: OrderStatus;
  cancelled: boolean;
  createdAt: number;
  itemCount: number;
  itemSummary: string;
  total: number;
  paymentStatus: PaymentStatus;
}

export interface PublicLookupResult {
  socialName: string;
  orders: PublicLookupOrder[];
}

/** Kết quả tra 1 đơn bằng số đơn + social name: chỉ trả code & accessKey để chuyển tới bill. */
export interface PublicTrackResult {
  code: number;
  accessKey: string;
}

/** Kết quả khách đặt hàng: dùng để mở bill. */
export interface PublicOrderCreated {
  code: number;
  accessKey: string;
}

export interface PublicShopInfo {
  shopName: string;
  contactUrl: string | null;
  contactNote: string | null;
  purchaseRules: string | null;
  bankBin: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankAccountName: string | null;
  feeMode: FeeMode;
  feeRate: number;
}

export interface PublicCampaign {
  id: number;
  name: string;
  isOpen: boolean;
  pickupNote: string | null;
  pickupTimeNote: string | null;
  pickupImageKey: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  pickupMapsUrl: string | null;
  pickupPhotos: CampaignPickupPhoto[];
}

export interface PublicProduct {
  id: number;
  name: string;
  kind: ProductKind;
  collection: string | null;
  variant: string | null;
  price: number;
  imageKey: string | null;
  soldOut: boolean;
}

/** Hạn mức mua còn lại (chỉ trả giới hạn và phần còn lại, không lộ số đơn hay chi tiết tài khoản). */
export interface PublicPurchaseUsage {
  maxQuantity: number;
  maxValue: number;
  remainingQuantity: number;
  remainingValue: number;
}

export interface StockRow {
  productId: number;
  name: string;
  variant: string | null;
  kind: ProductKind;
  collection: string | null;
  imageKey: string | null;
  isActive: boolean;
  soldOut: boolean;
  /** Tổng SL trong tất cả đơn chưa huỷ của đợt */
  need: number;
  /** Tổng SL đã nhập qua các lần nhập hàng (+ stock_moves cũ nếu có) */
  bought: number;
  /** Còn thiếu = max(0, need - bought) */
  missing: number;
  /** Dư = max(0, bought - need) */
  surplus: number;
}

export interface RestockBatchItem {
  id: number;
  productId: number;
  name: string;
  variant: string | null;
  imageKey: string | null;
  quantity: number;
}

export interface RestockBatch {
  id: number;
  campaignId: number;
  batchNumber: number;
  note: string | null;
  actor: string | null;
  createdAt: number;
  itemCount: number;
  totalQuantity: number;
  items: RestockBatchItem[];
}

export interface StockSummary {
  /** Tổng số đơn đang hoạt động (chưa huỷ) trong đợt */
  activeOrderCount: number;
  /** Tổng món cần mua (tổng SL trong đơn chưa huỷ) */
  totalNeed: number;
  /** Tổng còn thiếu = sum(max(0, need - bought)) */
  totalMissing: number;
}

export interface StockReport {
  summary: StockSummary;
  rows: StockRow[];
  batches: RestockBatch[];
  /** Tổng SL từ bảng stock_moves cũ (nếu có) */
  legacyMovedTotal: number;
  /** Đơn đã tiếp nhận mà hàng trong kho đủ để soạn (theo thứ tự xác nhận) */
  packableOrderIds: number[];
}

export interface Stats {
  orderCount: number;
  byStatus: Record<OrderStatus, number>;
  cancelled: number;
  subtotal: number;
  feeAmount: number;
  discountAmount: number;
  shippingFee: number;
  total: number;
  paidCash: number;
  paidTransfer: number;
  unpaid: number;
  unpaidCount: number;
}

export interface SheetsExportProduct {
  id: number;
  name: string;
  variant: string | null;
  shortLabel: string;
  kind: ProductKind;
  collection: string | null;
  need: number;
  bought: number;
}

export interface SheetsExportOrder {
  code: number;
  socialName: string;
  quantities: Record<string, number>;
  extraItems: { name: string; quantity: number }[];
  total: number;
  fulfillment: Fulfillment;
  fulfillmentLabel: string;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paymentLabel: string;
  status: OrderStatus;
  statusLabel: string;
}

export interface SheetsExportRestockBatch {
  batchNumber: number;
  label: string;
  createdAt: number;
  note: string | null;
  quantities: Record<string, number>;
}

export interface SheetsExportPayload {
  campaignName: string;
  generatedAt: number;
  products: SheetsExportProduct[];
  orders: SheetsExportOrder[];
  restocks: SheetsExportRestockBatch[];
}

export interface SheetsExportResult {
  ok: true;
  spreadsheetUrl: string;
  ordersWritten: number;
  batchesWritten: number;
}

export interface SheetsSyncStatus {
  campaignId: number;
  syncedAt: number | null;
  ordersWritten: number | null;
  batchesWritten: number | null;
  spreadsheetUrl: string | null;
}

export interface UpdateOrderResult {
  order: OrderDetail;
  /** đơn bị lùi từ "Đã đủ hàng" về "Đã tiếp nhận" do thêm món */
  revertedToPreparing: boolean;
  /** đơn đã thu tiền, tổng tăng → chuyển về Chưa thu; số tiền cần thu thêm */
  revertedToUnpaid: boolean;
  extraToCollect: number;
}

export interface PurchaseRuleViolation {
  message: string;
  hasBox: boolean;
  limits: { maxQuantity: number; maxValue: number };
  existingQuantity: number;
  existingValue: number;
  incomingQuantity: number;
  incomingValue: number;
  totalQuantity: number;
  totalValue: number;
  exceededQuantity: boolean;
  exceededValue: boolean;
}

export interface PurchaseLimitErrorBody {
  error: string;
  code: "PURCHASE_LIMIT_EXCEEDED";
  ruleViolation: PurchaseRuleViolation;
}
