import { FEE_MODE_LABEL, STATUS_LABEL } from "@shared/constants";
import { formatVnd } from "@shared/pricing";
import type { OrderDetail } from "@shared/types";

export function lookupLink(socialName: string): string {
  return `${location.origin}/?name=${encodeURIComponent(socialName)}`;
}

/** Tin nhắn tóm tắt đơn để dán vào Messenger/Zalo. */
export function buildOrderMessage(order: OrderDetail, shopName: string): string {
  const lines = [
    `[${shopName}] Đơn #${order.code} của ${order.socialName}`,
    ...order.items.map((i) => `• ${i.name} ×${i.quantity}: ${formatVnd(i.lineTotal)}`),
  ];
  if (order.feeAmount > 0) lines.push(`• Phí cam (${FEE_MODE_LABEL[order.feeMode].toLowerCase()}): ${formatVnd(order.feeAmount)}`);
  lines.push(`Tổng: ${formatVnd(order.total)}`);
  if (order.paymentStatus === "paid") lines.push("Thanh toán: đã thanh toán ✅");
  else if (order.paidAmount > 0) lines.push(`Đã thanh toán ${formatVnd(order.paidAmount)}, cần thanh toán thêm ${formatVnd(order.total - order.paidAmount)}`);
  lines.push(`Trạng thái: ${order.cancelledAt ? "Đã huỷ" : STATUS_LABEL[order.status]}`);
  lines.push(`Xem tiến độ đơn: ${lookupLink(order.socialName)}`);
  return lines.join("\n");
}
