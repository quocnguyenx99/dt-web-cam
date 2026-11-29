import { AlertTriangleIcon, PlusIcon, SearchIcon, UserIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { PLATFORM_LABEL, STATUS_SHORT } from "@shared/constants";
import { normalizeName } from "@shared/normalize";
import type { Customer, CustomerWithOpenOrders } from "@shared/types";
import { CustomerFormDialog } from "@/components/customer-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatVnd } from "@/lib/format";
import { useCustomers } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Gõ tên để tìm khách cũ; không có thì tạo mới (dialog tự cảnh báo khi trùng tên). */
export function CustomerPicker({ onSelect }: { onSelect: (c: CustomerWithOpenOrders) => void }) {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const { data, isFetching } = useCustomers(q);
  const [creating, setCreating] = useState(false);
  const exact = q ? data?.find((c) => normalizeName(c.socialName) === normalizeName(q)) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Gõ social name của khách…" className="h-11 pl-9" />
      </div>

      {exact && (
        <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-medium text-foreground">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
          Đã có khách tên "{exact.socialName}". Nếu đúng người thì chọn bên dưới; nếu là người khác, bấm "Tạo khách mới" và đặt tên phân biệt.
        </p>
      )}

      <div className={cn("flex max-h-80 flex-col divide-y overflow-y-auto rounded-xl border bg-card", isFetching && "opacity-70")}>
        {data?.map((c) => (
          <button key={c.id} type="button" onClick={() => onSelect(c)} className="flex items-center gap-3 px-3 py-2.5 text-left hover:bg-accent">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <UserIcon className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className={cn("truncate font-bold text-foreground", c.id === exact?.id && "text-primary")}>{c.socialName}</p>
              <p className="truncate text-xs font-medium text-muted-foreground">
                {c.platform ? `${PLATFORM_LABEL[c.platform]} · ` : ""}
                {c.orderCount} đơn{c.note ? ` · ${c.note}` : ""}
              </p>
            </div>
            {c.openOrders.length > 0 && <Badge variant="preparing">{c.openOrders.length} đơn đang mở</Badge>}
          </button>
        ))}
        {data && !data.length && <p className="px-3 py-4 text-center text-sm font-medium text-muted-foreground">{q ? "Chưa có khách tên này" : "Chưa có khách nào"}</p>}
      </div>

      <Button type="button" variant="outline" onClick={() => setCreating(true)}>
        <PlusIcon /> Tạo khách mới{q ? ` "${search.trim()}"` : ""}
      </Button>

      <CustomerFormDialog
        open={creating}
        onOpenChange={setCreating}
        initialName={search.trim()}
        onSaved={(c: Customer) => onSelect({ ...c, openOrders: [], orderCount: 0 })}
        onUseExisting={onSelect}
      />
    </div>
  );
}

/** Khách đang có đơn mở → hỏi gộp vào đơn cũ hay tạo đơn mới. */
export function MergePrompt({
  customer,
  onMerge,
  onCreateNew,
}: {
  customer: CustomerWithOpenOrders;
  onMerge: (orderId: number) => void;
  onCreateNew: () => void;
}) {
  const allPaid = customer.openOrders.every((o) => o.paymentStatus === "paid");
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-warning/50 bg-warning/10 p-4">
      <div className="flex gap-2">
        <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-warning" />
        <div>
          <p className="font-bold text-foreground">{customer.socialName} đang có đơn chưa giao</p>
          <p className="text-sm font-medium text-muted-foreground">Khách đặt thêm? Thêm món vào đơn cũ để khách nhận 1 lần, hoặc tạo đơn riêng.</p>
        </div>
      </div>
      {customer.openOrders.map((o) => (
        <div key={o.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-bold text-foreground">
              #{o.code}, {STATUS_SHORT[o.status].toLowerCase()}
            </span>
            <span className="font-medium text-foreground">
              {o.itemCount} món, <b className="font-extrabold">{formatVnd(o.total)}</b>
            </span>
          </div>
          {o.paymentStatus === "paid" && (
            <p className="text-xs font-semibold text-destructive">
              Đơn này đã thu {formatVnd(o.paidAmount)}. Thêm món sẽ chuyển về "Chưa thu" và phải thu thêm phần chênh lệch.
            </p>
          )}
          {o.status === "ready" && <p className="text-xs font-medium text-muted-foreground">Đơn đã đủ hàng, thêm món sẽ chuyển về "Đã tiếp nhận".</p>}
          <Button type="button" size="sm" variant={o.paymentStatus === "paid" ? "outline" : "default"} onClick={() => onMerge(o.id)}>
            Thêm món vào đơn #{o.code}
          </Button>
        </div>
      ))}
      <Button type="button" variant={allPaid ? "default" : "outline"} onClick={onCreateNew}>
        Tạo đơn mới riêng
      </Button>
    </div>
  );
}
