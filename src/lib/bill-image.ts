import { domToBlob } from "modern-screenshot";

/**
 * Chụp khung bill thành ảnh PNG. Điện thoại hỗ trợ chia sẻ file thì mở bảng chia sẻ (chọn Messenger/Zalo),
 * không thì tải ảnh về máy. Trả về cách đã làm để báo cho khách.
 */
export async function saveBillImage(node: HTMLElement, fileName: string): Promise<"shared" | "downloaded" | "cancelled"> {
  await document.fonts.ready;
  const blob = await domToBlob(node, { scale: Math.min(3, Math.max(2, window.devicePixelRatio)), backgroundColor: "#fff7f2" });
  if (!blob) throw new Error("Không tạo được ảnh bill");
  const file = new File([blob], fileName, { type: "image/png" });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      // chia sẻ lỗi → tải về
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
