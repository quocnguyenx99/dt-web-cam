import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type {
  FeeMode,
  Fulfillment,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Platform,
  ProductKind,
  StockKind,
  StockLocation,
} from "../../shared/constants";

const now = sql`(unixepoch() * 1000)`;

/** Đợt bán (mỗi concert một đợt): danh sách món, điểm nhận và số liệu kho riêng. */
export const campaigns = sqliteTable("campaigns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Khách còn đặt hàng được trên web */
  isOpen: integer("is_open", { mode: "boolean" }).notNull().default(true),
  pickupNote: text("pickup_note"),
  pickupTimeNote: text("pickup_time_note"),
  pickupImageKey: text("pickup_image_key"),
  pickupLat: real("pickup_lat"),
  pickupLng: real("pickup_lng"),
  pickupMapsUrl: text("pickup_maps_url"),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

/** Nhiều ảnh điểm nhận hàng theo đợt (thứ tự sortOrder tăng dần). */
export const campaignPickupPhotos = sqliteTable(
  "campaign_pickup_photos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    campaignId: integer("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    imageKey: text("image_key").notNull(),
    caption: text("caption"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("campaign_pickup_photos_campaign_idx").on(t.campaignId, t.sortOrder)],
);

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    campaignId: integer("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    name: text("name").notNull(),
    kind: text("kind").$type<ProductKind>().notNull().default("merch"),
    collection: text("collection"),
    variant: text("variant"),
    price: integer("price").notNull().default(0),
    imageKey: text("image_key"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    soldOut: integer("sold_out", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [index("products_campaign_idx").on(t.campaignId, t.isActive)],
);

export const customers = sqliteTable(
  "customers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    socialName: text("social_name").notNull(),
    nameNormalized: text("name_normalized").notNull(),
    platform: text("platform").$type<Platform>(),
    note: text("note"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [uniqueIndex("customers_name_normalized_uq").on(t.nameNormalized)],
);

export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Số đơn tăng dần toàn hệ thống (#1, #2…) */
    code: integer("code").notNull(),
    /** Chuỗi ngẫu nhiên trong link bill gửi khách, để xem bill mà không cần nhập social name */
    accessKey: text("access_key").notNull(),
    campaignId: integer("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    source: text("source").$type<OrderSource>().notNull().default("admin"),
    status: text("status").$type<OrderStatus>().notNull().default("preparing"),
    fulfillment: text("fulfillment").$type<Fulfillment>().notNull().default("concert"),
    recipientName: text("recipient_name"),
    recipientPhone: text("recipient_phone"),
    recipientAddress: text("recipient_address"),
    /** null = phí ship báo sau */
    shippingFee: integer("shipping_fee"),
    customerNote: text("customer_note"),
    cancelledAt: integer("cancelled_at"),
    paymentStatus: text("payment_status").$type<PaymentStatus>().notNull().default("unpaid"),
    paymentMethod: text("payment_method").$type<PaymentMethod>(),
    /** Số tiền đã thu ở lần đánh dấu "Đã thu" gần nhất; giữ lại khi đơn được thêm món sau khi đã thu. */
    paidAmount: integer("paid_amount").notNull().default(0),
    feeMode: text("fee_mode").$type<FeeMode>().notNull().default("per_item"),
    feeRate: integer("fee_rate").notNull().default(0),
    feeAmount: integer("fee_amount").notNull().default(0),
    discountAmount: integer("discount_amount").notNull().default(0),
    subtotal: integer("subtotal").notNull().default(0),
    total: integer("total").notNull().default(0),
    noteInternal: text("note_internal"),
    createdAt: integer("created_at").notNull().default(now),
    confirmedAt: integer("confirmed_at"),
    readyAt: integer("ready_at"),
    deliveredAt: integer("delivered_at"),
    paidAt: integer("paid_at"),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [
    uniqueIndex("orders_code_uq").on(t.code),
    index("orders_customer_idx").on(t.customerId),
    index("orders_campaign_idx").on(t.campaignId, t.status),
    index("orders_status_idx").on(t.status, t.createdAt),
  ],
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    productKind: text("product_kind").$type<ProductKind>().notNull().default("merch"),
    name: text("name").notNull(),
    imageKey: text("image_key"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: integer("line_total").notNull(),
    addedAt: integer("added_at").notNull().default(now),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

export const orderEvents = sqliteTable(
  "order_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    actor: text("actor"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("order_events_order_idx").on(t.orderId)],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** Nhập hàng theo nơi để (legacy). Giữ nguyên bảng để không mất dữ liệu cũ. */
export const stockMoves = sqliteTable(
  "stock_moves",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    campaignId: integer("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    location: text("location").$type<StockLocation>().notNull(),
    quantity: integer("quantity").notNull(),
    kind: text("kind").$type<StockKind>().notNull(),
    groupId: text("group_id"),
    note: text("note"),
    actor: text("actor"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("stock_moves_campaign_idx").on(t.campaignId, t.productId)],
);

/** Lần nhập hàng (Lần 1, Lần 2…) theo từng đợt bán. */
export const restockBatches = sqliteTable(
  "restock_batches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    campaignId: integer("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    batchNumber: integer("batch_number").notNull(),
    note: text("note"),
    actor: text("actor"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("restock_batches_campaign_idx").on(t.campaignId, t.batchNumber),
    uniqueIndex("restock_batches_campaign_batch_uq").on(t.campaignId, t.batchNumber),
  ],
);

/** Từng món + số lượng trong một lần nhập hàng. */
export const restockItems = sqliteTable(
  "restock_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => restockBatches.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    index("restock_items_batch_idx").on(t.batchId),
    index("restock_items_product_idx").on(t.productId),
  ],
);
