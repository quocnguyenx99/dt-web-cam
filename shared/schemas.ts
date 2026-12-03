import { z } from "zod";
import {
  FEE_MODES,
  FULFILLMENTS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PLATFORMS,
  PRODUCT_KINDS,
  PUBLIC_FULFILLMENTS,
  STOCK_LOCATIONS,
} from "./constants";
import { normalizeName } from "./normalize";

const money = z.coerce.number().int("Phải là số nguyên").min(0, "Không được âm").max(1_000_000_000);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

/** Chỉ cho phép URL http:// hoặc https:// (trả về null nếu rỗng hoặc protocol nguy hiểm như javascript:/data:). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

const optionalHttpUrl = (max: number) =>
  optionalText(max).refine(
    (v) => v === null || safeHttpUrl(v) !== null,
    "Liên kết chỉ hỗ trợ http:// hoặc https://",
  );

/** Key ảnh tải lên R2 luôn nằm trong thư mục `products/` với đuôi ảnh hợp lệ. */
export const UPLOAD_IMAGE_KEY_RE = /^products\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp|gif)$/i;
export const uploadImageKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(UPLOAD_IMAGE_KEY_RE, "Mã ảnh không hợp lệ");
export const optionalUploadImageKeySchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .pipe(uploadImageKeySchema.nullable());

export const DEFAULT_PURCHASE_RULES = [
  "🐰 Rule mua hàng",
  "• Mỗi tài khoản Threads được mua tối đa 5 món, tổng không quá 800.000đ (cộng dồn tất cả đơn bạn đã đặt).",
  "• Đơn có Box thẻ 1.200.000đ: tối đa 3 món, tổng không quá 1.600.000đ.",
  "• Bạn có thể đặt nhiều đơn, miễn tổng các đơn vẫn đúng rule nha!",
].join("\n");

export const loginSchema = z.object({
  password: z.string().min(1, "Nhập mật khẩu"),
});

export const lookupSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên social của bạn").max(100),
});

/** Tra 1 đơn: số đơn + social name phải khớp nhau. */
export const trackSchema = z.object({
  code: z.coerce.number().int().positive("Nhập số đơn"),
  name: z.string().trim().min(1, "Nhập tên social bạn dùng khi đặt").max(100),
});

export const pickupPhotoInputSchema = z.object({
  id: z.number().int().positive().optional(),
  imageKey: uploadImageKeySchema,
  caption: optionalText(200),
});
export type PickupPhotoInput = z.input<typeof pickupPhotoInputSchema>;

export const campaignInputSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên đợt").max(80),
  isOpen: z.boolean().default(true),
  pickupNote: optionalText(500),
  pickupTimeNote: optionalText(200),
  pickupImageKey: optionalUploadImageKeySchema,
  pickupLat: z.number().min(-90).max(90).nullable().optional().transform((v) => v ?? null),
  pickupLng: z.number().min(-180).max(180).nullable().optional().transform((v) => v ?? null),
  pickupMapsUrl: optionalHttpUrl(500),
  /** Danh sách ảnh điểm nhận hàng (theo thứ tự hiển thị) */
  pickupPhotos: z.array(pickupPhotoInputSchema).max(30).optional(),
  /** Chỉ dùng khi tạo đợt: sao chép danh sách món từ đợt này */
  copyFromCampaignId: z.number().int().positive().nullable().optional(),
});
export type CampaignInput = z.input<typeof campaignInputSchema>;

export const productInputSchema = z.object({
  campaignId: z.number().int().positive(),
  name: z.string().trim().min(1, "Nhập tên sản phẩm").max(120),
  price: money,
  kind: z.enum(PRODUCT_KINDS).default("merch"),
  collection: optionalText(80),
  variant: optionalText(80),
  imageKey: optionalUploadImageKeySchema,
  isActive: z.boolean().default(true),
  soldOut: z.boolean().default(false),
});
export type ProductInput = z.input<typeof productInputSchema>;

export const customerInputSchema = z.object({
  socialName: z
    .string()
    .trim()
    .min(1, "Nhập social name")
    .max(100)
    .refine((v) => normalizeName(v).length > 0, "Nhập social name hợp lệ"),
  platform: z.enum(PLATFORMS).optional().nullable(),
  note: optionalText(300),
});
export type CustomerInput = z.input<typeof customerInputSchema>;

export const orderLineSchema = z.object({
  /** id dòng có sẵn (giữ giá đã chốt); bỏ trống với món mới thêm */
  itemId: z.number().int().positive().optional(),
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(999),
});
export type OrderLineInput = z.infer<typeof orderLineSchema>;

export const feeSchema = z.object({
  feeMode: z.enum(FEE_MODES).default("per_item"),
  feeRate: money.default(0),
});

/** Hình thức nhận + thông tin ship (bắt buộc khi ship). */
const deliveryFields = {
  fulfillment: z.enum(FULFILLMENTS),
  recipientName: optionalText(100),
  recipientPhone: optionalText(20),
  recipientAddress: optionalText(300),
};

function requireShipInfo<T extends { fulfillment: string; recipientName: string | null; recipientPhone: string | null; recipientAddress: string | null }>(
  v: T,
  ctx: z.RefinementCtx,
) {
  if (v.fulfillment !== "sg_ship") return;
  if (!v.recipientName) ctx.addIssue({ code: "custom", path: ["recipientName"], message: "Nhập tên người nhận" });
  if (!v.recipientPhone || !/^[0-9+ .-]{8,20}$/.test(v.recipientPhone)) {
    ctx.addIssue({ code: "custom", path: ["recipientPhone"], message: "Nhập số điện thoại người nhận" });
  }
  if (!v.recipientAddress) ctx.addIssue({ code: "custom", path: ["recipientAddress"], message: "Nhập địa chỉ nhận hàng" });
}

export const createOrderSchema = feeSchema
  .extend({
    campaignId: z.number().int().positive(),
    customerId: z.number().int().positive(),
    items: z.array(orderLineSchema).min(1, "Chọn ít nhất 1 món"),
    noteInternal: optionalText(500),
    shippingFee: money.nullable().default(null),
    overrideLimit: z.boolean().optional(),
    ...deliveryFields,
    fulfillment: z.enum(PUBLIC_FULFILLMENTS, { message: "Chọn cách nhận hàng hợp lệ" }),
  })
  .superRefine(requireShipInfo);
export type CreateOrderInput = z.input<typeof createOrderSchema>;

export const updateOrderSchema = feeSchema
  .extend({
    customerId: z.number().int().positive(),
    items: z.array(orderLineSchema).min(1, "Đơn phải có ít nhất 1 món"),
    noteInternal: optionalText(500),
    shippingFee: money.nullable().default(null),
    overrideLimit: z.boolean().optional(),
    ...deliveryFields,
  })
  .superRefine(requireShipInfo);
export type UpdateOrderInput = z.input<typeof updateOrderSchema>;

/** Khách tự đặt hàng trên web (chỉ cho chọn các hình thức nhận công khai). */
export const publicOrderSchema = z.object({
  campaignId: z.number().int().positive(),
  socialName: z
    .string()
    .trim()
    .min(1, "Nhập tên Threads để shop nhận ra bạn")
    .max(100)
    .refine((v) => normalizeName(v).length > 0, "Nhập tên Threads hợp lệ để shop nhận ra bạn"),
  platform: z.enum(PLATFORMS).nullable().optional(),
  items: z
    .array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(99) }))
    .min(1, "Chọn ít nhất 1 món")
    .max(50),
  customerNote: optionalText(300),
  /** Bẫy bot: ô ẩn, người thật không điền */
  website: z.string().max(0).optional(),
  fulfillment: z.enum(PUBLIC_FULFILLMENTS, { message: "Chọn cách nhận hàng hợp lệ" }),
  recipientName: optionalText(100),
  recipientPhone: optionalText(20),
  recipientAddress: optionalText(300),
});
export type PublicOrderInput = z.input<typeof publicOrderSchema>;

export const orderStateSchema = z
  .object({
    status: z.enum(ORDER_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
    cancelled: z.boolean().optional(),
    overrideLimit: z.boolean().optional(),
  })
  .refine(
    (v) => v.status !== undefined || v.paymentStatus !== undefined || v.paymentMethod !== undefined || v.cancelled !== undefined,
    "Không có thay đổi",
  );
export type OrderStateInput = z.infer<typeof orderStateSchema>;

export const splitOrderSchema = z.object({
  itemIds: z.array(z.number().int().positive()).min(1, "Chọn món cần tách"),
});

export const stockMoveSchema = z.object({
  campaignId: z.number().int().positive(),
  productId: z.number().int().positive(),
  location: z.enum(STOCK_LOCATIONS),
  /** Âm = bớt (nhập nhầm, hàng lỗi) */
  quantity: z
    .number()
    .int()
    .min(-999)
    .max(999)
    .refine((v) => v !== 0, "Số lượng phải khác 0"),
  note: optionalText(200),
});
export type StockMoveInput = z.input<typeof stockMoveSchema>;

export const stockTransferSchema = z.object({
  campaignId: z.number().int().positive(),
  productId: z.number().int().positive(),
  from: z.enum(STOCK_LOCATIONS),
  quantity: z.number().int().min(1).max(999),
});
export type StockTransferInput = z.input<typeof stockTransferSchema>;

export const restockBatchItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1, "Số lượng phải lớn hơn 0").max(9999),
});

export const restockBatchItemsSchema = z
  .array(restockBatchItemSchema)
  .min(1, "Chọn ít nhất 1 món")
  .max(500)
  .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, "Sản phẩm bị trùng trong lần nhập");

export const restockBatchInputSchema = z.object({
  campaignId: z.number().int().positive(),
  note: optionalText(300),
  createdAt: z.number().int().positive().optional(),
  items: restockBatchItemsSchema,
});
export type RestockBatchInput = z.input<typeof restockBatchInputSchema>;

export const restockBatchUpdateSchema = z.object({
  note: optionalText(300),
  createdAt: z.number().int().positive().optional(),
  items: restockBatchItemsSchema,
});
export type RestockBatchUpdateInput = z.input<typeof restockBatchUpdateSchema>;

export const settingsSchema = z.object({
  shopName: z.string().trim().min(1).max(80),
  contactUrl: optionalHttpUrl(300),
  contactNote: optionalText(300),
  purchaseRules: optionalText(2000),
  feeMode: z.enum(FEE_MODES).default("per_item"),
  feeRate: money.default(0),
  /** Mã BIN ngân hàng (6 số, theo NAPAS) để tạo QR chuyển khoản (legacy) */
  bankBin: optionalText(10),
  bankName: optionalText(60),
  bankAccount: optionalText(30),
  bankAccountName: optionalText(80),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  shopName: "Pick merch - raspberrycardinal",
  contactUrl: "https://www.threads.com/@raspberrycardinal",
  contactNote: null,
  purchaseRules: DEFAULT_PURCHASE_RULES,
  feeMode: "per_item",
  feeRate: 0,
  bankBin: null,
  bankName: null,
  bankAccount: null,
  bankAccountName: null,
};
