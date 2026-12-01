import { useQueryClient } from "@tanstack/react-query";
import { EyeIcon, EyeOffIcon, Loader2Icon, LockIcon } from "lucide-react";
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
  const [showPassword, setShowPassword] = useState(false);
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
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="pr-11"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? <EyeOffIcon className="size-4" aria-hidden="true" /> : <EyeIcon className="size-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="actor" className="font-bold">Tên gọi của bạn</Label>
            <Input id="actor" placeholder="vd: Quốc, Lan…" value={actor} onChange={(e) => setActorName(e.target.value)} maxLength={40} />
            <p className="text-xs font-medium text-muted-foreground">Dùng để ghi lại ai đã thao tác trên đơn.</p>
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Đăng nhập
          </Button>
        </form>
      </Card>
    </div>
  );
}
