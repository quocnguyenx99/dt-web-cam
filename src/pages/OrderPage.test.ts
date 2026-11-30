import { describe, expect, it } from "vitest";
import { shouldRedirectEmptyInfoStep } from "./OrderPage";

describe("shouldRedirectEmptyInfoStep", () => {
  it("redirects when entering ?step=info directly with an empty cart", () => {
    expect(
      shouldRedirectEmptyInfoStep({
        placed: false,
        cartReady: true,
        productsReady: true,
        quantity: 0,
        step: "info",
      }),
    ).toBe(true);
  });

  it("never redirects after an order has been placed so /don/:code?k=... keeps its accessKey", () => {
    expect(
      shouldRedirectEmptyInfoStep({
        placed: true,
        cartReady: true,
        productsReady: true,
        quantity: 0,
        step: "info",
      }),
    ).toBe(false);
  });

  it("does not redirect when on pick step, cart has items, or data is still loading", () => {
    expect(
      shouldRedirectEmptyInfoStep({
        placed: false,
        cartReady: true,
        productsReady: true,
        quantity: 2,
        step: "info",
      }),
    ).toBe(false);

    expect(
      shouldRedirectEmptyInfoStep({
        placed: false,
        cartReady: true,
        productsReady: true,
        quantity: 0,
        step: "pick",
      }),
    ).toBe(false);

    expect(
      shouldRedirectEmptyInfoStep({
        placed: false,
        cartReady: false,
        productsReady: true,
        quantity: 0,
        step: "info",
      }),
    ).toBe(false);

    expect(
      shouldRedirectEmptyInfoStep({
        placed: false,
        cartReady: true,
        productsReady: false,
        quantity: 0,
        step: "info",
      }),
    ).toBe(false);
  });
});
