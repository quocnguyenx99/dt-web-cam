import { ArrowLeftIcon, CopyIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { PLATFORM_LABEL } from "@shared/constants";
import { CustomerFormDialog } from "@/components/customer-form-dialog";
import { PaymentBadge, StatusBadge } from "@/components/order-bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { formatTime, formatVnd } from "@/lib/format";
import { lookupLink } from "@/lib/order-message";
import { useCustomer, useDeleteCustomer } from "@/lib/queries";

export default function CustomerDetailPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { data, isPending } = useCustomer(id);
  const remove = useDeleteCustomer();
  const [editing, setEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  if (isPending) return <Skeleton className="h-60" />;
  if (!data) return <p className="py-10 text-center font-medium text-muted-foreground">Không tìm thấy khách hàng</p>;
  const { customer, orders } = data;
  const unpaidTotal = orders.filter((o) => !o.cancelledAt && o.paymentStatus === "unpaid").reduce((s, o) => s + o.total - o.paidAmount, 0);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(lookupLink(customer.socialName));
      toast.success("Đã copy link tra cứu");
    } catch {
      toast.error("Không copy được");
    }
  }

  async function confirmDelete() {
    try {
      await remove.mutateAsync(customer.id);
      toast.success("Đã xoá khách hàng");
      setConfirmDeleteOpen(false);
      navigate("/admin/customers", { replace: true });
    } catch (err) {
      setConfirmDeleteOpen(false);
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Quay lại">
          <ArrowLeftIcon />
        </Button>
        <h1 className="flex-1 break-words text-xl font-extrabold text-foreground">{customer.socialName}</h1>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          <PencilIcon /> Sửa
        </Button>
      </div>

      <Card className="flex flex-col gap-2 p-4 text-sm">
        {customer.platform && <p className="font-medium text-foreground">Nền tảng: {PLATFORM_LABEL[customer.platform]}</p>}
        {customer.note && <p className="whitespace-pre-wrap font-medium text-muted-foreground">{customer.note}</p>}
        <p className="font-medium text-foreground">
          {orders.length} đơn · Còn phải thu: <b className="font-extrabold text-destructive tabular-nums">{formatVnd(unpaidTotal)}</b>
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link to={`/admin/orders/new?customerId=${customer.id}`}>
              <PlusIcon /> Tạo đơn
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={copyLink}>
            <CopyIcon /> Copy link tra cứu
          </Button>
          {orders.length === 0 && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDeleteOpen(true)}>
              <Trash2Icon /> Xoá
            </Button>
          )}
        </div>
      </Card>

      <div className="flex flex-col gap-2">
        {orders.map((o) => (
          <Link key={o.id} to={`/admin/orders/${o.id}`}>
            <Card className="flex items-center justify-between gap-3 p-3 hover:bg-accent/50">
              <div className="flex flex-col gap-1">
                <p className="font-bold text-foreground">
                  <span className="text-primary">#{o.code}</span> <span className="text-xs font-medium text-muted-foreground">· {formatTime(o.createdAt)}</span>
                </p>
                <div className="flex flex-wrap gap-1">
                  <StatusBadge order={o} />
                  <PaymentBadge order={o} />
                </div>
              </div>
              <div className="text-right">
                <p className="font-extrabold text-foreground tabular-nums">{formatVnd(o.total)}</p>
                <p className="text-xs font-semibold text-muted-foreground">{o.itemCount} món</p>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <CustomerFormDialog open={editing} onOpenChange={setEditing} customer={customer} />

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={`Xoá khách "${customer.socialName}"?`}
        description="Hồ sơ khách hàng này sẽ bị xoá vĩnh viễn khỏi hệ thống và không thể khôi phục."
        confirmLabel="Xoá khách"
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
