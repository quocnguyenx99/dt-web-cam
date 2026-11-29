import { AlertTriangleIcon, Loader2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PLATFORM_LABEL, PLATFORMS, type Platform } from "@shared/constants";
import type { Customer, CustomerWithOpenOrders } from "@shared/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, errorMessage } from "@/lib/api";
import { formatAgo } from "@/lib/format";
import { useSaveCustomer } from "@/lib/queries";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer?: Customer | null;
  initialName?: string;
  onSaved?: (customer: Customer) => void;
  /** Khi tên đã tồn tại và admin xác nhận "đúng người này" */
  onUseExisting?: (customer: CustomerWithOpenOrders) => void;
}

export function CustomerFormDialog({ open, onOpenChange, customer, initialName = "", onSaved, onUseExisting }: Props) {
  const save = useSaveCustomer();
  const [socialName, setSocialName] = useState("");
  const [platform, setPlatform] = useState<Platform | "">("");
  const [note, setNote] = useState("");
  const [duplicate, setDuplicate] = useState<CustomerWithOpenOrders | null>(null);

  useEffect(() => {
    if (!open) return;
    setSocialName(customer?.socialName ?? initialName);
    setPlatform(customer?.platform ?? "");
    setNote(customer?.note ?? "");
    setDuplicate(null);
  }, [open, customer, initialName]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const saved = await save.mutateAsync({
        id: customer?.id,
        input: { socialName, platform: platform || null, note },
      });
      toast.success(customer ? "Đã lưu khách hàng" : "Đã thêm khách hàng");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      const existing = err instanceof ApiError ? (err.data as { existing?: CustomerWithOpenOrders })?.existing : undefined;
      if (existing) setDuplicate(existing);
      else toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="admin-shell">
        <DialogHeader>
          <DialogTitle className="font-bold text-foreground">{customer ? "Sửa khách hàng" : "Khách hàng mới"}</DialogTitle>
          <DialogDescription>Khách sẽ tra cứu đơn bằng đúng social name này (không phân biệt dấu, hoa thường).</DialogDescription>
        </DialogHeader>

        {duplicate && (
          <div className="flex flex-col gap-3 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
            <div className="flex gap-2">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <div>
                <p className="font-bold text-foreground">Đã có khách tên "{duplicate.socialName}"</p>
                <p className="text-muted-foreground">
                  {duplicate.platform ? `${PLATFORM_LABEL[duplicate.platform]} · ` : ""}
                  {duplicate.orderCount} đơn · tạo {formatAgo(duplicate.createdAt)}
                  {duplicate.note ? ` · ${duplicate.note}` : ""}
                </p>
              </div>
            </div>
            <p>
              Nếu là <b>người khác</b>, hãy thêm hậu tố phân biệt rồi lưu lại, ví dụ "{duplicate.socialName} (Zalo)" hoặc "
              {duplicate.socialName} 2", và báo khách tra cứu bằng tên mới.
            </p>
            {onUseExisting && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onUseExisting(duplicate);
                  onOpenChange(false);
                }}
              >
                Đúng người này – dùng khách cũ
              </Button>
            )}
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="c-name">Social name *</Label>
            <Input id="c-name" autoComplete="off" value={socialName} onChange={(e) => setSocialName(e.target.value)} required maxLength={100} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="c-platform">Nền tảng</Label>
            <NativeSelect id="c-platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")}>
              <option value="">— Không chọn —</option>
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABEL[p]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="c-note">Ghi chú nội bộ</Label>
            <Textarea id="c-note" placeholder="Link Facebook, SĐT… để phân biệt khách trùng tên" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2Icon className="animate-spin" />} Lưu
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
