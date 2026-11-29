import { format, formatDistanceToNow, isToday, isYesterday } from "date-fns";
import { vi } from "date-fns/locale";

export { formatVnd } from "@shared/pricing";

export function formatTime(ms: number): string {
  const d = new Date(ms);
  if (isToday(d)) return `${format(d, "HH:mm")} hôm nay`;
  if (isYesterday(d)) return `${format(d, "HH:mm")} hôm qua`;
  return format(d, "HH:mm dd/MM/yyyy");
}

export function formatAgo(ms: number): string {
  return formatDistanceToNow(new Date(ms), { addSuffix: true, locale: vi });
}

export function formatDate(ms: number): string {
  return format(new Date(ms), "dd/MM/yyyy");
}

/** Rút gọn tên biến thể cho chip chọn nhanh: "Size L" -> "(L)", "Đen, Size L" -> "Đen (L)". */
export function formatVariantChip(variant: string | null): string {
  if (!variant) return "";
  const sizeOnly = variant.match(/^Size\s+(.+)$/i);
  if (sizeOnly) return `(${sizeOnly[1].trim()})`;
  const colorAndSize = variant.match(/^(.+?),\s*Size\s+(.+)$/i);
  if (colorAndSize) return `${colorAndSize[1].trim()} (${colorAndSize[2].trim()})`;
  return variant;
}
