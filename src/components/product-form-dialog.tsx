import { zodResolver } from "@hookform/resolvers/zod";
import { CameraIcon, ImageIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { PRODUCT_KIND_LABEL, PRODUCT_KINDS } from "@shared/constants";
import { type ProductInput, productInputSchema } from "@shared/schemas";
import type { Product } from "@shared/types";
import { ProductImage } from "@/components/order-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/api";
import { useCurrentCampaign } from "@/lib/campaign";
import { uploadProductImage } from "@/lib/image";
import { useDeleteProduct, useProducts, useSaveProduct } from "@/lib/queries";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: Product | null;
  onSaved?: (product: Product) => void;
}

const empty = { name: "", price: 0, kind: "merch" as const, collection: null, variant: null, imageKey: null, isActive: true, soldOut: false };

export function ProductFormDialog({ open, onOpenChange, product, onSaved }: Props) {
  const save = useSaveProduct();
  const remove = useDeleteProduct();
  const campaignId = useCurrentCampaign().campaign?.id ?? 0;
  const { data: products } = useProducts(campaignId || undefined);
  const [uploading, setUploading] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const form = useForm<ProductInput>({ resolver: zodResolver(productInputSchema) as never, defaultValues: { ...empty, campaignId } });
  const imageKey = form.watch("imageKey");
  const name = form.watch("name");

  useEffect(() => {
    if (open) form.reset(product ? { ...product } : { ...empty, campaignId });
  }, [open, product, form, campaignId]);

  const collections = [...new Set((products ?? []).map((p) => p.collection).filter(Boolean))] as string[];

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      form.setValue("imageKey", await uploadProductImage(file), { shouldDirty: true });
    } catch (err) {
      toast.error(`Không tải được ảnh: ${errorMessage(err)}`);
    } finally {
      setUploading(false);
    }
  }

  const onSubmit = form.handleSubmit(async (input) => {
    try {
      const saved = await save.mutateAsync({ id: product?.id, input });
      toast.success(product ? "Đã lưu sản phẩm" : "Đã thêm sản phẩm");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  async function onDelete() {
    if (!product || !confirm(`Xoá sản phẩm "${product.name}"? Các đơn cũ vẫn giữ tên và giá đã chốt.`)) return;
    try {
      await remove.mutateAsync(product.id);
      toast.success("Đã xoá sản phẩm");
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const errors = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="admin-shell">
        <DialogHeader>
          <DialogTitle className="font-bold text-foreground">{product ? "Sửa sản phẩm" : "Thêm sản phẩm"}</DialogTitle>
          <DialogDescription>Ảnh không bắt buộc – không có ảnh sẽ hiện tên sản phẩm.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex gap-3">
            <ProductImage imageKey={imageKey ?? null} name={name} className="size-24 shrink-0" />
            <div className="flex flex-1 flex-col gap-2">
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onPickFile} />
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
              <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => cameraRef.current?.click()}>
                {uploading ? <Loader2Icon className="animate-spin" /> : <CameraIcon />} Chụp ảnh
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                <ImageIcon /> Chọn từ máy
              </Button>
              {imageKey && (
                <Button type="button" variant="ghost" size="sm" onClick={() => form.setValue("imageKey", null, { shouldDirty: true })}>
                  Bỏ ảnh
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="p-name">Tên sản phẩm *</Label>
            <Input id="p-name" autoComplete="off" {...form.register("name")} aria-invalid={!!errors.name} />
            {errors.name && <p className="text-xs font-medium text-destructive">{errors.name.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="p-price">Giá bán (đ) *</Label>
              <Input id="p-price" type="number" inputMode="numeric" min={0} step={1000} {...form.register("price")} aria-invalid={!!errors.price} />
              {errors.price && <p className="text-xs font-medium text-destructive">{errors.price.message}</p>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-kind">Loại sản phẩm</Label>
              <NativeSelect id="p-kind" {...form.register("kind")}>
                {PRODUCT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {PRODUCT_KIND_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="p-collection">Bộ / Concept</Label>
              <Input id="p-collection" list="collections" autoComplete="off" placeholder="Không bắt buộc" {...form.register("collection")} />
              <datalist id="collections">
                {collections.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-variant">Biến thể</Label>
              <Input id="p-variant" autoComplete="off" placeholder="Màu, mẫu…" {...form.register("variant")} />
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border-2 border-border bg-muted/40 p-3">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" {...form.register("isActive")} />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">Đang mở bán (hiển thị)</span>
                <span className="text-xs text-muted-foreground">Bỏ tick: ẩn khỏi trang đặt hàng của khách và form tạo đơn của shop.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" {...form.register("soldOut")} />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">Hết hàng (Sold out)</span>
                <span className="text-xs text-muted-foreground">Khách vẫn thấy món với nhãn Sold out nhưng không đặt được; admin vẫn chọn tạo đơn được.</span>
              </span>
            </label>
          </div>

          <DialogFooter>
            {product && (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={onDelete}>
                <Trash2Icon /> Xoá
              </Button>
            )}
            <Button type="submit" disabled={save.isPending || uploading}>
              {save.isPending && <Loader2Icon className="animate-spin" />} Lưu
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
