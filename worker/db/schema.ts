import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { FeeMode, OrderStatus, PaymentMethod, PaymentStatus, Platform } from "../../shared/constants";

const now = sql`(unixepoch() * 1000)`;

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    collection: text("collection"),
    variant: text("variant"),
    price: integer("price").notNull().default(0),
    imageKey: text("image_key"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [index("products_active_idx").on(t.isActive)],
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
    code: text("code").notNull(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    status: text("status").$type<OrderStatus>().notNull().default("preparing"),
    cancelledAt: integer("cancelled_at"),
    paymentStatus: text("payment_status").$type<PaymentStatus>().notNull().default("unpaid"),
    paymentMethod: text("payment_method").$type<PaymentMethod>(),
    /** Số tiền đã thu ở lần đánh dấu "Đã thu" gần nhất; giữ lại khi đơn được thêm món sau khi đã thu. */
    paidAmount: integer("paid_amount").notNull().default(0),
    feeMode: text("fee_mode").$type<FeeMode>().notNull().default("per_item"),
    feeRate: integer("fee_rate").notNull().default(0),
    feeAmount: integer("fee_amount").notNull().default(0),
    subtotal: integer("subtotal").notNull().default(0),
    total: integer("total").notNull().default(0),
    noteInternal: text("note_internal"),
    createdAt: integer("created_at").notNull().default(now),
    readyAt: integer("ready_at"),
    deliveredAt: integer("delivered_at"),
    paidAt: integer("paid_at"),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [
    uniqueIndex("orders_code_uq").on(t.code),
    index("orders_customer_idx").on(t.customerId),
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
