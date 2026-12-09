import { FULFILLMENT_LABEL, type PublicFulfillment, type StockLocation, locationOf } from "./constants";

/** Việt Nam luôn UTC+7, không đổi giờ mùa hè (DST). */
export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";
export const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface PublicFulfillmentConfig {
  value: PublicFulfillment;
  label: string;
  hint: string;
  /** Ngày cuối cùng còn được chọn (YYYY-MM-DD, hết 23:59:59 giờ Việt Nam). null = luôn mở. */
  expiresAfterVnDate: string | null;
  stockLocation: StockLocation;
}

/** Cấu hình duy nhất cho các ngày nhận hàng công khai và kho tương ứng. */
export const PUBLIC_FULFILLMENT_OPTIONS: readonly PublicFulfillmentConfig[] = [
  {
    value: "concert_day3",
    label: FULFILLMENT_LABEL.concert_day3,
    hint: "Nhận ngày 5/12/2026 tại điểm hẹn concert",
    expiresAfterVnDate: "2026-12-05",
    stockLocation: locationOf("concert_day3"),
  },
  {
    value: "concert_day4",
    label: FULFILLMENT_LABEL.concert_day4,
    hint: "Nhận ngày 6/12/2026 tại điểm hẹn concert",
    expiresAfterVnDate: "2026-12-06",
    stockLocation: locationOf("concert_day4"),
  },
  {
    value: "sg_1012",
    label: FULFILLMENT_LABEL.sg_1012,
    hint: "Trả đơn từ 15h ngày 10/12/2026 tại Sài Gòn",
    expiresAfterVnDate: "2026-12-10",
    stockLocation: locationOf("sg_1012"),
  },
  {
    value: "sg_1112",
    label: FULFILLMENT_LABEL.sg_1112,
    hint: "Trả đơn từ 15h ngày 11/12/2026 tại Sài Gòn",
    expiresAfterVnDate: "2026-12-11",
    stockLocation: locationOf("sg_1112"),
  },
  {
    value: "sg_1212",
    label: FULFILLMENT_LABEL.sg_1212,
    hint: "Trả đơn từ 15h ngày 12/12/2026 tại Sài Gòn",
    expiresAfterVnDate: "2026-12-12",
    stockLocation: locationOf("sg_1212"),
  },
  {
    value: "sg_1312",
    label: FULFILLMENT_LABEL.sg_1312,
    hint: "Trả đơn từ 15h ngày 13/12/2026 tại Sài Gòn",
    expiresAfterVnDate: "2026-12-13",
    stockLocation: locationOf("sg_1312"),
  },
  {
    value: "sg_pickup",
    label: FULFILLMENT_LABEL.sg_pickup,
    hint: "Chưa chốt ngày, shop nhắn hẹn bạn nhận hoặc ship hàng sau",
    expiresAfterVnDate: null,
    stockLocation: locationOf("sg_pickup"),
  },
] as const;

const OPTION_MAP = new Map<PublicFulfillment, PublicFulfillmentConfig>(
  PUBLIC_FULFILLMENT_OPTIONS.map((o) => [o.value, o]),
);

/** Mốc 00:00 giờ Việt Nam của ngày YYYY-MM-DD (ms). null nếu chuỗi không hợp lệ. */
export function vnDayStartMs(vnDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(vnDate);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - VN_UTC_OFFSET_MS;
  return Number.isFinite(ms) ? ms : null;
}

/** Mốc thời gian bắt đầu ngày hôm sau theo giờ Việt Nam (00:00:00.000+07:00), là ngưỡng hết hạn chính xác. */
export function getExpirationCutoffMs(vnDate: string): number {
  const [year, month, day] = vnDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0) - VN_UTC_OFFSET_MS;
}

export function isFulfillmentAvailable(fulfillment: PublicFulfillment, nowMs: number): boolean {
  const config = OPTION_MAP.get(fulfillment);
  if (!config) return false;
  if (!config.expiresAfterVnDate) return true;
  return nowMs < getExpirationCutoffMs(config.expiresAfterVnDate);
}

export function getAvailablePublicFulfillments(nowMs: number): PublicFulfillmentConfig[] {
  return PUBLIC_FULFILLMENT_OPTIONS.filter((o) => isFulfillmentAvailable(o.value, nowMs));
}

export function getExpiredFulfillmentMessage(fulfillment: PublicFulfillment): string {
  return `Hình thức "${FULFILLMENT_LABEL[fulfillment]}" đã hết hạn chọn. Vui lòng chọn ngày nhận khác hoặc ${FULFILLMENT_LABEL.sg_pickup}.`;
}
