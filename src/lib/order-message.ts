import { FEE_MODE_LABEL, FULFILLMENT_LABEL, STATUS_LABEL } from "@shared/constants";
import { formatVnd } from "@shared/pricing";
import type { OrderDetail } from "@shared/types";

export function lookupLink(socialName: string): string {
  return `${location.origin}/tra-cuu?name=${encodeURIComponent(socialName)}`;
}

export function billLink(order: Pick<OrderDetail, "code" | "accessKey">): string {
  return `${location.origin}/don/${order.code}?k=${order.accessKey}`;
}

/** Tin nhắn tóm tắt đơn để dán vào Messenger/Zalo/Threads. */
export function buildOrderMessage(order: OrderDetail, shopName: string): string {
  const lines = [
    `[${shopName}] Đơn #${order.code} của ${order.socialName}`,
    ...order.items.map((i) => `• ${i.name} ×${i.quantity}: ${formatVnd(i.lineTotal)}`),
  ];
  if (order.discountAmount > 0) lines.push(`• Khuyến mãi: -${formatVnd(order.discountAmount)}`);
  if (order.feeAmount > 0) lines.push(`• Phí cam (${FEE_MODE_LABEL[order.feeMode].toLowerCase()}): ${formatVnd(order.feeAmount)}`);
  if (order.fulfillment === "sg_ship") lines.push(`• Phí ship: ${order.shippingFee === null ? "báo sau" : formatVnd(order.shippingFee)}`);
  lines.push(`Tổng: ${formatVnd(order.total)}`);
  if (order.paymentStatus === "paid") lines.push("Thanh toán: đã thanh toán ✅");
  else if (order.paidAmount > 0) lines.push(`Đã thanh toán ${formatVnd(order.paidAmount)}, cần thanh toán thêm ${formatVnd(order.total - order.paidAmount)}`);
  lines.push(`Nhận hàng: ${FULFILLMENT_LABEL[order.fulfillment]}`);
  lines.push(`Trạng thái: ${order.cancelledAt ? "Đã huỷ" : STATUS_LABEL[order.status]}`);
  lines.push(`Xem bill: ${billLink(order)}`);
  return lines.join("\n");
}
