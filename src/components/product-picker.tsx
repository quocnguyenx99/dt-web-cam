import { useMemo } from "react";
import type { Product } from "@shared/types";
import { VariantProductPicker } from "@/components/variant-product-picker";
import { useProducts } from "@/lib/queries";

/** Bộ chọn sản phẩm gộp theo tên + chip biến thể dùng chung với Kho. */
export function ProductPicker({
  campaignId,
  quantities,
  onSetQty,
}: {
  campaignId: number;
  quantities: Map<number, number>;
  onSetQty: (p: Product, nextQty: number) => void;
}) {
  const { data, isPending } = useProducts(campaignId);
  const allProducts = useMemo(() => data ?? [], [data]);

  return (
    <VariantProductPicker
      products={allProducts}
      isPending={isPending}
      quantities={quantities}
      onChangeQty={onSetQty}
      showPrice
      showCollections
      allowCreateProduct
      onProductCreated={(saved) => onSetQty(saved, (quantities.get(saved.id) ?? 0) + 1)}
      maxQty={999}
      searchPlaceholder="Tìm sản phẩm…"
    />
  );
}
