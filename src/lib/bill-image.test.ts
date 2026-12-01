import { describe, expect, it, vi } from "vitest";
import { detectBillSavePlatform, saveBillImage } from "./bill-image";

const fakeNode = {} as HTMLElement;
const fakeBlob = new Blob(["png"], { type: "image/png" });
const fakeDataUrl = "data:image/png;base64,cG5n";

const ANDROID_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_MESSENGER_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S928B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FBAN/Orca-Android;FBAV/480.0.0.0;]";
const ANDROID_ZALO_UA =
  "Mozilla/5.0 (Linux; Android 13; CPH2415; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 ZaloTheme/light";
const IPHONE_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1";

describe("detectBillSavePlatform", () => {
  it("distinguishes Android Chrome, Android in-app browsers, and iOS", () => {
    expect(detectBillSavePlatform(ANDROID_CHROME_UA)).toEqual({
      isIOS: false,
      isAndroid: true,
      isInAppBrowser: false,
    });
    expect(detectBillSavePlatform(ANDROID_MESSENGER_UA)).toEqual({
      isIOS: false,
      isAndroid: true,
      isInAppBrowser: true,
    });
    expect(detectBillSavePlatform(ANDROID_ZALO_UA)).toEqual({
      isIOS: false,
      isAndroid: true,
      isInAppBrowser: true,
    });
    expect(detectBillSavePlatform(IPHONE_SAFARI_UA)).toEqual({
      isIOS: true,
      isAndroid: false,
      isInAppBrowser: false,
    });
  });
});

describe("saveBillImage", () => {
  it("downloads directly on Android Chrome without relying on navigator.share", async () => {
    const shareFiles = vi.fn();
    const downloadBlob = vi.fn(() => true);

    const res = await saveBillImage(fakeNode, "bill-12.png", {
      captureBlob: async () => fakeBlob,
      toDataUrl: async () => fakeDataUrl,
      userAgent: ANDROID_CHROME_UA,
      canShareFiles: () => true,
      shareFiles,
      downloadBlob,
    });

    expect(shareFiles).not.toHaveBeenCalled();
    expect(downloadBlob).toHaveBeenCalledWith(fakeBlob, "bill-12.png");
    expect(res).toEqual({ status: "downloaded", imageUrl: fakeDataUrl });
  });

  it("opens full-screen preview fallback on Android Chrome if anchor download cannot run", async () => {
    const res = await saveBillImage(fakeNode, "bill-12.png", {
      captureBlob: async () => fakeBlob,
      toDataUrl: async () => fakeDataUrl,
      userAgent: ANDROID_CHROME_UA,
      downloadBlob: () => false,
    });

    expect(res).toEqual({ status: "preview", imageUrl: fakeDataUrl });
  });

  it("opens full-screen preview directly in Android in-app browsers (Messenger/Zalo/WebView)", async () => {
    const downloadBlob = vi.fn(() => true);

    const messengerRes = await saveBillImage(fakeNode, "bill-12.png", {
      captureBlob: async () => fakeBlob,
      toDataUrl: async () => fakeDataUrl,
      userAgent: ANDROID_MESSENGER_UA,
      downloadBlob,
    });
    const zaloRes = await saveBillImage(fakeNode, "bill-12.png", {
      captureBlob: async () => fakeBlob,
      toDataUrl: async () => fakeDataUrl,
      userAgent: ANDROID_ZALO_UA,
      downloadBlob,
    });

    expect(downloadBlob).not.toHaveBeenCalled();
    expect(messengerRes).toEqual({ status: "preview", imageUrl: fakeDataUrl });
    expect(zaloRes).toEqual({ status: "preview", imageUrl: fakeDataUrl });
  });

  it("uses native share sheet on iPhone when supported and falls back to preview if share fails", async () => {
    const okShare = vi.fn(async () => {});
    expect(
      await saveBillImage(fakeNode, "bill-12.png", {
        captureBlob: async () => fakeBlob,
        toDataUrl: async () => fakeDataUrl,
        userAgent: IPHONE_SAFARI_UA,
        canShareFiles: () => true,
        shareFiles: okShare,
      }),
    ).toEqual({ status: "shared" });
    expect(okShare).toHaveBeenCalledTimes(1);

    expect(
      await saveBillImage(fakeNode, "bill-12.png", {
        captureBlob: async () => fakeBlob,
        toDataUrl: async () => fakeDataUrl,
        userAgent: IPHONE_SAFARI_UA,
        canShareFiles: () => true,
        shareFiles: async () => {
          throw new DOMException("User gesture required", "NotAllowedError");
        },
      }),
    ).toEqual({ status: "preview", imageUrl: fakeDataUrl });

    expect(
      await saveBillImage(fakeNode, "bill-12.png", {
        captureBlob: async () => fakeBlob,
        toDataUrl: async () => fakeDataUrl,
        userAgent: IPHONE_SAFARI_UA,
        canShareFiles: () => true,
        shareFiles: async () => {
          throw new DOMException("Cancelled", "AbortError");
        },
      }),
    ).toEqual({ status: "cancelled" });
  });
});
