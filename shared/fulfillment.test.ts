import { describe, expect, it } from "vitest";
import { FULFILLMENT_LABEL, isConcertFulfillment, locationOf } from "./constants";
import {
  getAvailablePublicFulfillments,
  getExpirationCutoffMs,
  getExpiredFulfillmentMessage,
  isFulfillmentAvailable,
  PUBLIC_FULFILLMENT_OPTIONS,
} from "./fulfillment";

describe("fulfillment availability (Vietnam time UTC+7)", () => {
  it("DAY 3 khả dụng tới hết 2026-12-05 23:59:59.999 VN và hết hạn ngay 2026-12-06 00:00:00 VN", () => {
    const justBeforeMidnight = Date.parse("2026-12-05T23:59:59.999+07:00");
    const exactMidnight = Date.parse("2026-12-06T00:00:00.000+07:00");

    expect(getExpirationCutoffMs("2026-12-05")).toBe(exactMidnight);
    expect(isFulfillmentAvailable("concert_day3", justBeforeMidnight)).toBe(true);
    expect(isFulfillmentAvailable("concert_day3", exactMidnight)).toBe(false);

    // Ở thời điểm 2026-12-06 00:00:00 VN, DAY 4 và SG vẫn còn mở
    expect(isFulfillmentAvailable("concert_day4", exactMidnight)).toBe(true);
    expect(isFulfillmentAvailable("sg_pickup", exactMidnight)).toBe(true);
    expect(getAvailablePublicFulfillments(exactMidnight).map((o) => o.value)).toEqual(["concert_day4", "sg_1012", "sg_1112", "sg_1212", "sg_1312", "sg_pickup"]);
  });

  it("DAY 4 khả dụng tới hết 2026-12-06 23:59:59.999 VN và hết hạn ngay 2026-12-07 00:00:00 VN", () => {
    const justBeforeMidnight = Date.parse("2026-12-06T23:59:59.999+07:00");
    const exactMidnight = Date.parse("2026-12-07T00:00:00.000+07:00");

    expect(getExpirationCutoffMs("2026-12-06")).toBe(exactMidnight);
    expect(isFulfillmentAvailable("concert_day4", justBeforeMidnight)).toBe(true);
    expect(isFulfillmentAvailable("concert_day4", exactMidnight)).toBe(false);

    // Sau DAY 4 chỉ còn Nhận tại Sài Gòn / ship hàng sau
    expect(isFulfillmentAvailable("sg_pickup", exactMidnight)).toBe(true);
    expect(getAvailablePublicFulfillments(exactMidnight).map((o) => o.value)).toEqual(["sg_1012", "sg_1112", "sg_1212", "sg_1312", "sg_pickup"]);
  });

  it("trước ngày concert mọi lựa chọn đều khả dụng", () => {
    const beforeConcert = Date.parse("2026-11-28T10:00:00+07:00");
    expect(getAvailablePublicFulfillments(beforeConcert).map((o) => o.value)).toEqual([
      "concert_day3",
      "concert_day4",
      "sg_1012",
      "sg_1112",
      "sg_1212",
      "sg_1312",
      "sg_pickup",
    ]);
  });

  it("hiển thị nhãn và mô tả mới cho lựa chọn sg_pickup", () => {
    const sg = PUBLIC_FULFILLMENT_OPTIONS.find((o) => o.value === "sg_pickup");
    expect(FULFILLMENT_LABEL.sg_pickup).toBe("Nhận tại Sài Gòn / ship hàng sau");
    expect(sg?.label).toBe("Nhận tại Sài Gòn / ship hàng sau");
    expect(sg?.hint).toBe("Chưa chốt ngày, shop nhắn hẹn bạn nhận hoặc ship hàng sau");
    expect(getExpiredFulfillmentMessage("concert_day3")).toContain("Nhận tại Sài Gòn / ship hàng sau");
  });

  it("ánh xạ kho: các ngày concert vào kho concert, SG vào warehouse", () => {
    expect(locationOf("concert_day3")).toBe("concert");
    expect(locationOf("concert_day4")).toBe("concert");
    expect(locationOf("concert")).toBe("concert");
    expect(locationOf("sg_pickup")).toBe("warehouse");
    expect(locationOf("sg_ship")).toBe("warehouse");

    expect(isConcertFulfillment("concert_day3")).toBe(true);
    expect(isConcertFulfillment("concert_day4")).toBe(true);
    expect(isConcertFulfillment("concert")).toBe(true);
    expect(isConcertFulfillment("sg_pickup")).toBe(false);
    expect(isConcertFulfillment("sg_ship")).toBe(false);

    expect(PUBLIC_FULFILLMENT_OPTIONS.find((o) => o.value === "concert_day3")?.stockLocation).toBe("concert");
    expect(PUBLIC_FULFILLMENT_OPTIONS.find((o) => o.value === "concert_day4")?.stockLocation).toBe("concert");
    expect(PUBLIC_FULFILLMENT_OPTIONS.find((o) => o.value === "sg_pickup")?.stockLocation).toBe("warehouse");
  });

  it("ngày nhận SG 10–13/12 tự ẩn sau khi qua ngày (giờ VN)", () => {
    const at = (iso: string) => getAvailablePublicFulfillments(Date.parse(iso)).map((o) => o.value);
    expect(at("2026-12-10T23:59:59.999+07:00")).toEqual(["sg_1012", "sg_1112", "sg_1212", "sg_1312", "sg_pickup"]);
    expect(at("2026-12-11T00:00:00+07:00")).toEqual(["sg_1112", "sg_1212", "sg_1312", "sg_pickup"]);
    expect(at("2026-12-14T00:00:00+07:00")).toEqual(["sg_pickup"]);
  });
});
