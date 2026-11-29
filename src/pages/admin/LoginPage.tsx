import { useQueryClient } from "@tanstack/react-query";
import { Loader2Icon, LockIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getActor, setActor } from "@/lib/actor";
import { api, errorMessage } from "@/lib/api";

export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [actor, setActorName] = useState(getActor() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", json: { password } });
      setActor(actor);
      await qc.invalidateQueries({ queryKey: ["auth"] });
      navigate(params.get("next") ?? "/admin", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="admin-shell flex min-h-dvh items-center justify-center bg-gradient-to-b from-accent/70 to-background px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <LockIcon className="size-6" />
          </div>
          <h1 className="text-xl font-extrabold text-foreground">Quản trị đơn hàng</h1>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="password" className="font-bold">Mật khẩu</Label>
            <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="actor" className="font-bold">Tên gọi của bạn</Label>
            <Input id="actor" placeholder="vd: Quốc, Lan…" value={actor} onChange={(e) => setActorName(e.target.value)} maxLength={40} />
            <p className="text-xs font-medium text-muted-foreground">Dùng để ghi lại ai đã thao tác trên đơn.</p>
          </div>
          {error && <p className="text-sm font-semibold text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Đăng nhập
          </Button>
        </form>
      </Card>
    </div>
  );
}
