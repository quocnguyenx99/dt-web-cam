import { Loader2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_PURCHASE_RULES, DEFAULT_SETTINGS, type Settings } from "@shared/schemas";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getActor, setActor } from "@/lib/actor";
import { errorMessage } from "@/lib/api";
import { useSaveSettings, useSettings } from "@/lib/queries";

export default function SettingsPage() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const [form, setForm] = useState<Settings>(DEFAULT_SETTINGS);
  const [actor, setActorName] = useState(getActor() ?? "");

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await save.mutateAsync({ ...form, feeRate: 0 });
      setActor(actor);
      toast.success("Đã lưu cài đặt");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h1 className="text-xl font-extrabold text-foreground">Cài đặt</h1>

      <Card className="flex flex-col gap-4 p-4">
        <p className="font-bold text-foreground">Cửa hàng</p>
        <div className="grid gap-1.5">
          <Label htmlFor="shop">Tên hiển thị</Label>
          <Input id="shop" value={form.shopName} onChange={(e) => set("shopName", e.target.value)} required maxLength={80} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="contact">Link nhắn tin cho shop</Label>
          <Input
            id="contact"
            type="url"
            placeholder="https://www.threads.com/@raspberrycardinal"
            value={form.contactUrl ?? ""}
            onChange={(e) => set("contactUrl", e.target.value || null)}
          />
          <p className="text-xs font-medium text-muted-foreground">Khách bấm nút "Nhắn shop" trên bill và trang chủ.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="contact-note">Lời nhắn khi đơn sẵn sàng</Label>
          <Textarea
            id="contact-note"
            placeholder="Nhắn tin cho shop để hẹn chỗ nhận hàng nhé."
            value={form.contactNote ?? ""}
            onChange={(e) => set("contactNote", e.target.value || null)}
            maxLength={300}
          />
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-foreground">Rule mua hàng</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => set("purchaseRules", DEFAULT_PURCHASE_RULES)}
          >
            Khôi phục mặc định
          </Button>
        </div>
        <p className="-mt-2 text-xs font-medium text-muted-foreground">Hiển thị trên trang đặt hàng ngay phía trên danh sách sản phẩm.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="purchase-rules">Nội dung rule</Label>
          <Textarea
            id="purchase-rules"
            rows={6}
            maxLength={2000}
            value={form.purchaseRules ?? ""}
            onChange={(e) => set("purchaseRules", e.target.value || null)}
            placeholder={DEFAULT_PURCHASE_RULES}
          />
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <p className="font-bold text-foreground">Máy này</p>
        <div className="grid gap-1.5">
          <Label htmlFor="actor">Tên gọi (ghi vào lịch sử thao tác)</Label>
          <Input id="actor" value={actor} onChange={(e) => setActorName(e.target.value)} maxLength={40} />
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          Đổi mật khẩu đăng nhập: chạy <code className="rounded bg-muted px-1">npx wrangler secret put ADMIN_PASSWORD</code> – mọi máy sẽ phải đăng nhập lại.
        </p>
      </Card>

      <Button type="submit" size="lg" disabled={save.isPending}>
        {save.isPending && <Loader2Icon className="animate-spin" />} Lưu cài đặt
      </Button>
    </form>
  );
}
