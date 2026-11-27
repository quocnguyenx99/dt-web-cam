import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  classifySavedOrderError,
  reconcileSavedOrders,
  type SavedOrder,
  type SavedOrderCheckStatus,
} from "./public-api";

describe("saved order verification & pruning", () => {
  it("classifies 404 ApiError as not_found and keeps 5xx / network errors as error", () => {
    expect(classifySavedOrderError(new ApiError("Not found", 404, null))).toBe("not_found");
    expect(classifySavedOrderError(new ApiError("Server error", 500, null))).toBe("error");
    expect(classifySavedOrderError(new ApiError("Bad gateway", 502, null))).toBe("error");
    expect(classifySavedOrderError(new TypeError("Failed to fetch"))).toBe("error");
  });

  it("prunes 404 orders, keeps transient errors in storage, and renders only verified orders", () => {
    const saved: SavedOrder[] = [
      { code: 101, accessKey: "k1", createdAt: 1000 },
      { code: 102, accessKey: "k2", createdAt: 2000 },
      { code: 103, accessKey: "k3", createdAt: 3000 },
    ];
    const statuses = new Map<number, SavedOrderCheckStatus>([
      [101, "valid"],
      [102, "not_found"],
      [103, "error"],
    ]);

    const res = reconcileSavedOrders(saved, statuses);
    expect(res.prunedCodes).toEqual([102]);
    expect(res.kept.map((o) => o.code)).toEqual([101, 103]);
    expect(res.verified.map((o) => o.code)).toEqual([101]);
  });

  it("returns empty verified list and prunes all when every saved order is 404", () => {
    const saved: SavedOrder[] = [
      { code: 999, accessKey: "x", createdAt: 1000 },
      { code: 998, accessKey: "y", createdAt: 2000 },
    ];
    const statuses = new Map<number, SavedOrderCheckStatus>([
      [999, "not_found"],
      [998, "not_found"],
    ]);

    const res = reconcileSavedOrders(saved, statuses);
    expect(res.prunedCodes).toEqual([999, 998]);
    expect(res.kept).toEqual([]);
    expect(res.verified).toEqual([]);
  });
});
