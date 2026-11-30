import { useMutation } from "@tanstack/react-query";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PAYMENT_LABEL, STATUS_SHORT } from "@shared/constants";
import type { PublicLookupResult, PublicTrackResult } from "@shared/types";
import { PublicShell } from "@/components/public/public-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, errorMessage } from "@/lib/api";
import { formatTime, formatVnd } from "@/lib/format";
import { billPath } from "@/lib/public-api";

type Mode = "code" | "name";

export default function TrackPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(params.get("name") ? "name" : "code");
  const [code, setCode] = useState(params.get("code") ?? "");
  const [name, setName] = useState(params.get("name") ?? "");

  const track = useMutation({
    mutationFn: (input: { code: number; name: string }) =>
      api<PublicTrackResult>("/api/public/track", { method: "POST", json: input }),
    onSuccess: (res) => navigate(billPath(res.code, res.accessKey)),
  });
  const lookup = useMutation({
    mutationFn: (value: string) => api<PublicLookupResult>("/api/public/lookup", { method: "POST", json: { name: value } }),
  });

  // Link cũ trong tin nhắn (?name=…) thì tra luôn
  useEffect(() => {
    const initial = params.get("name");
    if (initial) lookup.mutate(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "code") {
      const n = Number(code.replace(/\D/g, ""));
      if (n && name.trim()) track.mutate({ code: n, name: name.trim() });
    } else if (name.trim()) {
      setParams({ name: name.trim() }, { replace: true });
      lookup.mutate(name.trim());
    }
  }

  const error = mode === "code" ? track.error : lookup.error;
  const pending = track.isPending || lookup.isPending;

  return (
    <PublicShell title="Tra cứu đơn">
      <h1 className="font-display text-2xl font-extrabold text-foreground">Tra cứu đơn</h1>
      <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList>
          <TabsTrigger value="code" className="font-bold">Theo số đơn</TabsTrigger>
          <TabsTrigger value="name" className="font-bold">Tất cả đơn của tôi</TabsTrigger>
        </TabsList>
      </Tabs>

      <form onSubmit={submit} className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4">
        {mode === "code" && (
          <div className="grid gap-1.5">
            <Label htmlFor="code" className="font-bold text-foreground">Số đơn trên bill</Label>
            <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="Ví dụ: 27" autoComplete="off" className="font-medium text-foreground" />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="name" className="font-bold text-foreground">Tên Threads bạn dùng khi đặt</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="@tenthreads" autoComplete="nickname" maxLength={100} className="font-medium text-foreground" />
        </div>
        <Button type="submit" size="lg" disabled={pending || !name.trim() || (mode === "code" && !code.trim())} className="font-bold">
          {pending ? <Loader2Icon className="animate-spin" /> : <SearchIcon />}
          Tra cứu
        </Button>
        {error && (
          <p className="text-center text-sm font-semibold text-destructive" role="alert">
            {errorMessage(error)}
          </p>
        )}
      </form>

      {mode === "name" && lookup.data && (
        <section className="flex flex-col gap-3">
          <p className="font-semibold text-foreground">
            {lookup.data.socialName} có {lookup.data.orders.length} đơn.
          </p>
          {lookup.data.orders.map((o) => (
            <article key={o.code} className="flex flex-col gap-2.5 rounded-3xl border border-border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-display text-lg font-extrabold text-foreground tabular-nums">#{o.code}</span>
                  {o.cancelled ? (
                    <Badge variant="cancelled">Đã huỷ</Badge>
                  ) : (
                    <Badge variant={o.status}>{STATUS_SHORT[o.status]}</Badge>
                  )}
                </div>
                <Badge variant={o.paymentStatus === "paid" ? "paid" : "unpaid"}>
                  {PAYMENT_LABEL[o.paymentStatus]}
                </Badge>
              </div>
              <p className="text-xs font-medium text-[var(--reading-muted)]">Đặt lúc {formatTime(o.createdAt)}</p>
              <p className="text-sm font-medium text-foreground">
                <span className="font-bold">{o.itemCount} món:</span> {o.itemSummary || "Không có món"}
              </p>
              <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
                <span className="font-display text-base font-extrabold text-primary tabular-nums">{formatVnd(o.total)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCode(String(o.code));
                    setMode("code");
                  }}
                >
                  Xem bill chi tiết
                </Button>
              </div>
            </article>
          ))}
        </section>
      )}
    </PublicShell>
  );
}
