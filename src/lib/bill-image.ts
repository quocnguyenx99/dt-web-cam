import { domToBlob } from "modern-screenshot";

export type SaveBillResult =
  | { status: "shared" }
  | { status: "downloaded"; imageUrl: string }
  | { status: "preview"; imageUrl: string }
  | { status: "cancelled" };

export function detectBillSavePlatform(userAgent: string) {
  const ua = userAgent || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isInAppBrowser =
    /FBAN|FBAV|FB_IAB|Instagram|Messenger|Zalo|Barcelona|Threads|Line\/|MicroMessenger|BytedanceWebview|TikTok|;\s*wv\b/i.test(ua);
  return { isIOS, isAndroid, isInAppBrowser };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Không đọc được dữ liệu ảnh bill"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Không đọc được dữ liệu ảnh bill"));
    reader.readAsDataURL(blob);
  });
}

function triggerAnchorDownload(blob: Blob, fileName: string): boolean {
  if (typeof document === "undefined") return false;
  const a = document.createElement("a");
  if (!("download" in a)) return false;

  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  try {
    a.click();
    return true;
  } catch {
    return false;
  } finally {
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  }
}

async function waitForFontsBriefly(timeoutMs = 800) {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  if (document.fonts.status === "loaded") return;
  await Promise.race([
    document.fonts.ready.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export interface SaveBillDeps {
  captureBlob?: (node: HTMLElement) => Promise<Blob | null>;
  toDataUrl?: (blob: Blob) => Promise<string>;
  downloadBlob?: (blob: Blob, fileName: string) => boolean;
  userAgent?: string;
  canShareFiles?: (file: File) => boolean;
  shareFiles?: (file: File) => Promise<void>;
}

/**
 * Chụp khung bill thành ảnh PNG:
 * - iPhone/iPad: dùng bảng chia sẻ hệ thống (có "Lưu ảnh"), lỗi hoặc không hỗ trợ thì mở ảnh toàn màn hình để nhấn giữ lưu.
 * - Trình duyệt trong app (Messenger/Facebook/Zalo/Threads/WebView): `<a download>` với blob không hoạt động tin cậy nên mở luôn ảnh toàn màn hình.
 * - Android Chrome & desktop: tải file qua `<a download>` gắn vào DOM (tránh mất user gesture ở `navigator.share` hoặc thiếu nút lưu ở share sheet); vẫn trả kèm `imageUrl` để xem toàn màn hình nếu cần.
 */
export async function saveBillImage(
  node: HTMLElement,
  fileName: string,
  deps: SaveBillDeps = {},
): Promise<SaveBillResult> {
  if (!deps.captureBlob) {
    await waitForFontsBriefly();
  }
  const blob = deps.captureBlob
    ? await deps.captureBlob(node)
    : await domToBlob(node, {
        scale: Math.min(2.5, Math.max(2, window.devicePixelRatio || 2)),
        backgroundColor: "#fff7f2",
        timeout: 15_000,
      });
  if (!blob) throw new Error("Không tạo được ảnh bill");

  const toDataUrl = deps.toDataUrl ?? blobToDataUrl;
  const ua = deps.userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const { isIOS, isInAppBrowser } = detectBillSavePlatform(ua);

  if (isIOS) {
    const file = new File([blob], fileName, { type: "image/png" });
    const canShare = deps.canShareFiles
      ? deps.canShareFiles(file)
      : Boolean(typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] }));
    if (canShare) {
      try {
        if (deps.shareFiles) await deps.shareFiles(file);
        else await navigator.share({ files: [file] });
        return { status: "shared" };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return { status: "cancelled" };
      }
    }
    return { status: "preview", imageUrl: await toDataUrl(blob) };
  }

  if (isInAppBrowser) {
    return { status: "preview", imageUrl: await toDataUrl(blob) };
  }

  const downloaded = (deps.downloadBlob ?? triggerAnchorDownload)(blob, fileName);
  const imageUrl = await toDataUrl(blob);
  return downloaded ? { status: "downloaded", imageUrl } : { status: "preview", imageUrl };
}
