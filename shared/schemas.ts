import { z } from "zod";
import { FEE_MODES, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, PLATFORMS } from "./constants";

const money = z.coerce.number().int("Phải là số nguyên").min(0, "Không được âm").max(1_000_000_000);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const loginSchema = z.object({
  password: z.string().min(1, "Nhập mật khẩu"),
});

export const lookupSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên social của bạn").max(100),
});

export const productInputSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên sản phẩm").max(120),
  price: money,
  collection: optionalText(80),
  variant: optionalText(80),
  imageKey: optionalText(200),
  isActive: z.boolean().default(true),
});
export type ProductInput = z.input<typeof productInputSchema>;

export const customerInputSchema = z.object({
  socialName: z.string().trim().min(1, "Nhập social name").max(100),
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
  feeMode: z.enum(FEE_MODES),
  feeRate: money,
});

export const createOrderSchema = feeSchema.extend({
  customerId: z.number().int().positive(),
  items: z.array(orderLineSchema).min(1, "Chọn ít nhất 1 món"),
  noteInternal: optionalText(500),
});
export type CreateOrderInput = z.input<typeof createOrderSchema>;

export const updateOrderSchema = feeSchema.extend({
  items: z.array(orderLineSchema).min(1, "Đơn phải có ít nhất 1 món"),
  noteInternal: optionalText(500),
});
export type UpdateOrderInput = z.input<typeof updateOrderSchema>;

export const orderStateSchema = z
  .object({
    status: z.enum(ORDER_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
    cancelled: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Không có thay đổi");
export type OrderStateInput = z.infer<typeof orderStateSchema>;

export const splitOrderSchema = z.object({
  itemIds: z.array(z.number().int().positive()).min(1, "Chọn món cần tách"),
});

export const settingsSchema = z.object({
  shopName: z.string().trim().min(1).max(80),
  contactUrl: optionalText(300),
  contactNote: optionalText(300),
  feeMode: z.enum(FEE_MODES),
  feeRate: money,
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  shopName: "Đơn Cam",
  contactUrl: null,
  contactNote: null,
  feeMode: "per_item",
  feeRate: 0,
};
