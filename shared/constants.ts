export const ORDER_STATUSES = ["preparing", "ready", "delivered"] as const;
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
  preparing: "Đang soạn",
  ready: "Đã soạn xong – có thể nhận",
  delivered: "Đã giao",
};

export const STATUS_SHORT: Record<OrderStatus, string> = {
  preparing: "Đang soạn",
  ready: "Sẵn sàng nhận",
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
