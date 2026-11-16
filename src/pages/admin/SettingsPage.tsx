import { Loader2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FEE_MODE_LABEL, FEE_MODES, type FeeMode } from "@shared/constants";
import { DEFAULT_SETTINGS, type Settings } from "@shared/schemas";
import { BANKS } from "@shared/vietqr";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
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
      await save.mutateAsync(form);
      setActor(actor);
      toast.success("Đã lưu cài đặt");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">Cài đặt</h1>

      <Card className="flex flex-col gap-4 p-4">
        <p className="font-semibold">Cửa hàng</p>
        <div className="grid gap-1.5">
          <Label htmlFor="shop">Tên hiển thị</Label>
          <Input id="shop" value={form.shopName} onChange={(e) => set("shopName", e.target.value)} required maxLength={80} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="contact">Link nhắn tin cho shop</Label>
          <Input
            id="contact"
            type="url"
            placeholder="https://m.me/tenpage hoặc https://zalo.me/..."
            value={form.contactUrl ?? ""}
            onChange={(e) => set("contactUrl", e.target.value || null)}
          />
          <p className="text-xs text-muted-foreground">Khách bấm nút "Nhắn tin cho shop" trên bill và trang tra cứu.</p>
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
        <p className="font-semibold">Phí cam mặc định</p>
        <p className="-mt-2 text-xs text-muted-foreground">Tự điền khi tạo đơn mới, vẫn sửa được trên từng đơn. Đặt 0 nếu đã tính vào giá sản phẩm.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="fee-mode">Cách tính</Label>
            <NativeSelect id="fee-mode" value={form.feeMode} onChange={(e) => set("feeMode", e.target.value as FeeMode)}>
              {FEE_MODES.map((m) => (
                <option key={m} value={m}>
                  {FEE_MODE_LABEL[m]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fee-rate">{form.feeMode === "per_item" ? "Mỗi món (đ)" : "Mỗi đơn (đ)"}</Label>
            <Input
              id="fee-rate"
              type="number"
              inputMode="numeric"
              min={0}
              step={1000}
              value={form.feeRate}
              onChange={(e) => set("feeRate", Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <p className="font-semibold">Chuyển khoản</p>
        <p className="-mt-2 text-xs text-muted-foreground">Hiện trên bill kèm mã QR có sẵn số tiền và nội dung "DON + số đơn". Để trống nếu chỉ nhận tiền mặt.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="bank">Ngân hàng</Label>
          <NativeSelect
            id="bank"
            value={form.bankBin ?? ""}
            onChange={(e) => {
              const bank = BANKS.find((b) => b.bin === e.target.value);
              setForm((f) => ({ ...f, bankBin: bank?.bin ?? null, bankName: bank?.name ?? null }));
            }}
          >
            <option value="">Chưa chọn</option>
            {BANKS.map((b) => (
              <option key={b.bin} value={b.bin}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bank-account">Số tài khoản</Label>
          <Input
            id="bank-account"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={form.bankAccount ?? ""}
            onChange={(e) => set("bankAccount", e.target.value.replace(/\s/g, "") || null)}
            maxLength={30}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bank-name">Tên chủ tài khoản</Label>
          <Input
            id="bank-name"
            autoComplete="off"
            placeholder="NGUYEN VAN A"
            value={form.bankAccountName ?? ""}
            onChange={(e) => set("bankAccountName", e.target.value.toUpperCase() || null)}
            maxLength={80}
          />
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <p className="font-semibold">Máy này</p>
        <div className="grid gap-1.5">
          <Label htmlFor="actor">Tên gọi (ghi vào lịch sử thao tác)</Label>
          <Input id="actor" value={actor} onChange={(e) => setActorName(e.target.value)} maxLength={40} />
        </div>
        <p className="text-xs text-muted-foreground">
          Đổi mật khẩu đăng nhập: chạy <code className="rounded bg-muted px-1">npx wrangler secret put ADMIN_PASSWORD</code> – mọi máy sẽ phải đăng nhập lại.
        </p>
      </Card>

      <Button type="submit" size="lg" disabled={save.isPending}>
        {save.isPending && <Loader2Icon className="animate-spin" />} Lưu cài đặt
      </Button>
    </form>
  );
}
