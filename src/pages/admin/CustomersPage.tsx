import { PlusIcon, SearchIcon, UserIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Link, useNavigate } from "react-router";
import { PLATFORM_LABEL } from "@shared/constants";
import { CustomerFormDialog } from "@/components/customer-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCustomers } from "@/lib/queries";

export default function CustomersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const { data, isPending } = useCustomers(q);
  const [creating, setCreating] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold text-foreground">Khách hàng</h1>
        <Button onClick={() => setCreating(true)}>
          <PlusIcon /> Thêm
        </Button>
      </div>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo social name" className="pl-9" />
      </div>

      {isPending ? (
        <Skeleton className="h-60" />
      ) : (
        <Card className="divide-y">
          {data?.map((c) => (
            <Link key={c.id} to={`/admin/customers/${c.id}`} className="flex items-center gap-3 p-3 hover:bg-accent">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <UserIcon className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="break-words font-bold text-foreground">{c.socialName}</p>
                <p className="break-words text-xs font-medium text-muted-foreground">
                  {c.platform ? `${PLATFORM_LABEL[c.platform]} · ` : ""}
                  {c.orderCount} đơn{c.note ? ` · ${c.note}` : ""}
                </p>
              </div>
              {c.openOrders.length > 0 && <Badge variant="preparing">{c.openOrders.length} đang mở</Badge>}
            </Link>
          ))}
          {!data?.length && <p className="p-6 text-center text-sm font-medium text-muted-foreground">{q ? "Không tìm thấy khách" : "Chưa có khách hàng"}</p>}
        </Card>
      )}

      <CustomerFormDialog
        open={creating}
        onOpenChange={setCreating}
        initialName={search.trim()}
        onSaved={(c) => navigate(`/admin/customers/${c.id}`)}
        onUseExisting={(c) => navigate(`/admin/customers/${c.id}`)}
      />
    </div>
  );
}
