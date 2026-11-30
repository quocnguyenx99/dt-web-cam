import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import {
  classifySavedOrderError,
  getMyOrders,
  reconcileSavedOrders,
  rememberOrder,
  removeMyOrderIfMatching,
  type SavedOrder,
  type SavedOrderCheckStatus,
  shouldPruneBillOrder,
} from "./public-api";

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
  vi.stubGlobal("localStorage", mockStorage);
  return mockStorage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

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

  it("drops a stale MY_ORDERS entry on BillPage 404 only when code and accessKey match", () => {
    installMemoryLocalStorage();
    rememberOrder({ code: 1, accessKey: "old-key-1", createdAt: 1000 });
    rememberOrder({ code: 2, accessKey: "valid-key-2", createdAt: 2000 });

    // Mismatched key for code 2 must NOT remove the valid saved order
    removeMyOrderIfMatching(2, "wrong-key");
    expect(getMyOrders().map((o) => `${o.code}:${o.accessKey}`)).toEqual(["2:valid-key-2", "1:old-key-1"]);

    // Matching stale code + key IS removed
    removeMyOrderIfMatching(1, "old-key-1");
    expect(getMyOrders().map((o) => `${o.code}:${o.accessKey}`)).toEqual(["2:valid-key-2"]);
  });

  it("only flags bill orders for pruning on 404 with valid code and key", () => {
    expect(shouldPruneBillOrder(3, "stale-key", new ApiError("Not found", 404, null))).toBe(true);
    expect(shouldPruneBillOrder(3, "stale-key", new ApiError("Server error", 500, null))).toBe(false);
    expect(shouldPruneBillOrder(3, null, new ApiError("Not found", 404, null))).toBe(false);
    expect(shouldPruneBillOrder(0, "stale-key", new ApiError("Not found", 404, null))).toBe(false);
    expect(shouldPruneBillOrder(Number.NaN, "stale-key", new ApiError("Not found", 404, null))).toBe(false);
  });
});
