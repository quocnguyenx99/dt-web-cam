import imageCompression from "browser-image-compression";
import { api } from "./api";

/** Nén ảnh (ảnh chụp điện thoại vài MB → ~150KB WebP) rồi upload lên R2, trả về key. */
export async function uploadProductImage(file: File): Promise<string> {
  const compressed = await imageCompression(file, {
    maxWidthOrHeight: 1000,
    maxSizeMB: 0.3,
    fileType: "image/webp",
    initialQuality: 0.8,
    useWebWorker: true,
  });
  const form = new FormData();
  form.append("file", new File([compressed], "image.webp", { type: compressed.type || "image/webp" }));
  const { key } = await api<{ key: string }>("/api/uploads", { method: "POST", body: form });
  return key;
}
