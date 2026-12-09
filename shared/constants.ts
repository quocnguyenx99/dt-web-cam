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

export const PRODUCT_KINDS = ["merch", "pack", "box"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const PRODUCT_KIND_LABEL: Record<ProductKind, string> = {
  merch: "Merch",
  pack: "Pack thẻ",
  box: "Box thẻ",
};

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

/** Các lựa chọn khách được chọn khi tự đặt hàng. */
/** Nhận tại Sài Gòn theo ngày cụ thể (đợt trả đơn 10–13/12/2026). */
export const SG_DAY_FULFILLMENTS = ["sg_1012", "sg_1112", "sg_1212", "sg_1312"] as const;
export type SgDayFulfillment = (typeof SG_DAY_FULFILLMENTS)[number];

export const PUBLIC_FULFILLMENTS = ["concert_day3", "concert_day4", ...SG_DAY_FULFILLMENTS, "sg_pickup"] as const;
export type PublicFulfillment = (typeof PUBLIC_FULFILLMENTS)[number];

/** Bao gồm cả giá trị cũ (concert, sg_ship) để đơn lịch sử vẫn hợp lệ. */
export const FULFILLMENTS = ["concert_day3", "concert_day4", "sg_pickup", "concert", "sg_ship", ...SG_DAY_FULFILLMENTS] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];

export const CONCERT_FULFILLMENTS = ["concert", "concert_day3", "concert_day4"] as const;

export const FULFILLMENT_LABEL: Record<Fulfillment, string> = {
  concert_day3: "Nhận tại concert DAY 3",
  concert_day4: "Nhận tại concert DAY 4",
  sg_pickup: "Nhận tại Sài Gòn / ship hàng sau",
  concert: "Nhận tại concert",
  sg_ship: "SG – ship tận nơi",
  sg_1012: "Nhận tại Sài Gòn 10/12",
  sg_1112: "Nhận tại Sài Gòn 11/12",
  sg_1212: "Nhận tại Sài Gòn 12/12",
  sg_1312: "Nhận tại Sài Gòn 13/12",
};

/** Mọi đơn nhận tại Sài Gòn (có ngày, chưa chọn ngày, ship). */
export const SG_FULFILLMENTS = [...SG_DAY_FULFILLMENTS, "sg_pickup", "sg_ship"] as const;

export const STOCK_LOCATIONS = ["warehouse", "concert"] as const;
export type StockLocation = (typeof STOCK_LOCATIONS)[number];

export const LOCATION_LABEL: Record<StockLocation, string> = { warehouse: "Kho (khách sạn)", concert: "Tại concert" };

export function isConcertFulfillment(fulfillment: Fulfillment): boolean {
  return fulfillment === "concert" || fulfillment === "concert_day3" || fulfillment === "concert_day4";
}

/** Đơn concert (gồm DAY 3, DAY 4 và đơn cũ) trả bằng hàng mang tới concert; đơn SG lấy từ kho. */
export function locationOf(fulfillment: Fulfillment): StockLocation {
  return isConcertFulfillment(fulfillment) ? "concert" : "warehouse";
}

export const STOCK_KINDS = ["purchase", "transfer", "adjust"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];
