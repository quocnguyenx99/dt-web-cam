export const ORDER_STATUSES = ["pending", "preparing", "ready", "delivered"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["cash", "transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FEE_MODES = ["per_item", "per_order"] as const;
export type FeeMode = (typeof FEE_MODES)[number];

export const PLATFORMS = ["facebook", "instagram", "zalo", "tiktok", "threads", "other"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Chờ shop xác nhận",
  preparing: "Đã tiếp nhận",
  ready: "Đã đủ hàng",
  delivered: "Đã giao",
};

export const STATUS_SHORT: Record<OrderStatus, string> = {
  pending: "Chờ xác nhận",
  preparing: "Đã tiếp nhận",
  ready: "Đã đủ hàng",
  delivered: "Đã giao",
};

export const PAYMENT_LABEL: Record<PaymentStatus, string> = { unpaid: "Chưa thu", paid: "Đã thu" };
export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "Tiền mặt", transfer: "Chuyển khoản" };
export const FEE_MODE_LABEL: Record<FeeMode, string> = { per_item: "Theo món", per_order: "Theo đơn" };

export const PLATFORM_LABEL: Record<Platform, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  zalo: "Zalo",
  tiktok: "TikTok",
  threads: "Threads",
  other: "Khác",
};

/** Món thêm sau thời điểm tạo đơn quá khoảng này được gắn nhãn "Mới thêm". */
export const ADDED_LATER_THRESHOLD_MS = 60_000;

export const ORDER_SOURCES = ["admin", "customer"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const FULFILLMENTS = ["concert", "sg_pickup", "sg_ship"] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];

export const FULFILLMENT_LABEL: Record<Fulfillment, string> = {
  concert: "Nhận tại concert",
  sg_pickup: "SG – tự đến lấy",
  sg_ship: "SG – ship tận nơi",
};

export const STOCK_LOCATIONS = ["warehouse", "concert"] as const;
export type StockLocation = (typeof STOCK_LOCATIONS)[number];

export const LOCATION_LABEL: Record<StockLocation, string> = { warehouse: "Kho (khách sạn)", concert: "Tại concert" };

/** Đơn concert trả bằng hàng mang tới concert; đơn SG lấy từ kho. */
export function locationOf(fulfillment: Fulfillment): StockLocation {
  return fulfillment === "concert" ? "concert" : "warehouse";
}

export const STOCK_KINDS = ["purchase", "transfer", "adjust"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];
