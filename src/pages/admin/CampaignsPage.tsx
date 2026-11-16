import { CameraIcon, CrosshairIcon, ImageIcon, LockIcon, MapPinIcon, PencilIcon, PlusIcon, Trash2Icon, UnlockIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { CampaignInput } from "@shared/schemas";
import type { CampaignWithCounts } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage, imageUrl } from "@/lib/api";
import { setCurrentCampaignId, useCurrentCampaign } from "@/lib/campaign";
import { formatDate } from "@/lib/format";
import { uploadProductImage } from "@/lib/image";
import { useDeleteCampaign, useSaveCampaign } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { mapsLink } from "@/pages/PickupPage";

/** Lấy toạ độ từ link Google Maps dạng dài. Link rút gọn (maps.app.goo.gl) không đọc được, vẫn lưu link để khách bấm mở. */
export function parseMapsCoords(url: string): { lat: number; lng: number } | null {
  const patterns = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

export default function CampaignsPage() {
  const { campaign: current, campaigns, isPending } = useCurrentCampaign();
  const [editing, setEditing] = useState<CampaignWithCounts | "new" | null>(null);
  const save = useSaveCampaign();
  const remove = useDeleteCampaign();

  async function toggleOpen(c: CampaignWithCounts) {
    try {
      await save.mutateAsync({ id: c.id, input: toInput(c, { isOpen: !c.isOpen }) });
      toast.success(c.isOpen ? `Đã ngừng nhận đơn: ${c.name}` : `Đã mở nhận đơn: ${c.name}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onDelete(c: CampaignWithCounts) {
    if (!confirm(`Xoá đợt "${c.name}" và ${c.productCount} món trong đợt?`)) return;
    try {
      await remove.mutateAsync(c.id);
      toast.success(`Đã xoá đợt ${c.name}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Đợt bán</h1>
          <p className="text-sm text-muted-foreground">Mỗi concert là một đợt, có danh sách món và điểm nhận hàng riêng.</p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon /> Tạo đợt
        </Button>
      </div>

      {isPending ? (
        <Skeleton className="h-40" />
      ) : !campaigns.length ? (
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="font-semibold">Chưa có đợt bán nào</p>
          <p className="text-sm text-muted-foreground">Tạo đợt đầu tiên (ví dụ "Concert Hà Nội") rồi thêm món để khách đặt hàng.</p>
          <Button onClick={() => setEditing("new")}>
            <PlusIcon /> Tạo đợt
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {campaigns.map((c) => {
            const link = mapsLink(c);
            const isCurrent = c.id === current?.id;
            return (
              <Card key={c.id} className={cn("flex flex-col gap-3 p-4", isCurrent && "border-2 border-primary/40")}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold">{c.name}</h2>
                      {c.isOpen ? <Badge variant="ready">Đang nhận đơn</Badge> : <Badge variant="outline">Đã đóng</Badge>}
                      {isCurrent && <Badge variant="place">Đang xem</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {c.productCount} món, {c.orderCount} đơn. Tạo {formatDate(c.createdAt)}
                    </p>
                  </div>
                  {c.pickupImageKey && <img src={imageUrl(c.pickupImageKey) ?? undefined} alt="" className="size-14 shrink-0 rounded-xl object-cover" />}
                </div>
                <div className="flex items-start gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
                  <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                  {c.pickupNote || link ? (
                    <div className="min-w-0">
                      {c.pickupNote && <p className="line-clamp-2">{c.pickupNote}</p>}
                      {c.pickupTimeNote && <p className="text-xs text-muted-foreground">{c.pickupTimeNote}</p>}
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary">
                          Xem trên Google Maps
                        </a>
                      ) : (
                        <p className="text-xs text-muted-foreground">Chưa ghim vị trí</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-muted-foreground">Chưa có điểm nhận hàng</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!isCurrent && (
                    <Button size="sm" variant="outline" onClick={() => setCurrentCampaignId(c.id)}>
                      Chọn xem đợt này
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => toggleOpen(c)} disabled={save.isPending}>
                    {c.isOpen ? <LockIcon /> : <UnlockIcon />}
                    {c.isOpen ? "Ngừng nhận đơn" : "Mở nhận đơn"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(c)}>
                    <PencilIcon /> Sửa
                  </Button>
                  {c.orderCount === 0 && (
                    <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => onDelete(c)} aria-label={`Xoá đợt ${c.name}`}>
                      <Trash2Icon />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && <CampaignDialog campaign={editing === "new" ? null : editing} campaigns={campaigns} onClose={() => setEditing(null)} />}
    </div>
  );
}

function toInput(c: CampaignWithCounts, patch: Partial<CampaignInput> = {}): CampaignInput {
  return {
    name: c.name,
    isOpen: c.isOpen,
    pickupNote: c.pickupNote,
    pickupTimeNote: c.pickupTimeNote,
    pickupImageKey: c.pickupImageKey,
    pickupLat: c.pickupLat,
    pickupLng: c.pickupLng,
    pickupMapsUrl: c.pickupMapsUrl,
    ...patch,
  };
}

function CampaignDialog({ campaign, campaigns, onClose }: { campaign: CampaignWithCounts | null; campaigns: CampaignWithCounts[]; onClose: () => void }) {
  const [name, setName] = useState(campaign?.name ?? "");
  const [isOpen, setIsOpen] = useState(campaign?.isOpen ?? true);
  const [copyFrom, setCopyFrom] = useState<number | null>(campaign ? null : (campaigns[0]?.id ?? null));
  const [note, setNote] = useState(campaign?.pickupNote ?? "");
  const [timeNote, setTimeNote] = useState(campaign?.pickupTimeNote ?? "");
  const [imageKey, setImageKey] = useState(campaign?.pickupImageKey ?? null);
  const [coords, setCoords] = useState(campaign?.pickupLat != null && campaign.pickupLng != null ? { lat: campaign.pickupLat, lng: campaign.pickupLng } : null);
  const [mapsUrl, setMapsUrl] = useState(campaign?.pickupMapsUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const [locating, setLocating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const save = useSaveCampaign();

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      setImageKey(await uploadProductImage(file));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function locate() {
    if (!navigator.geolocation) return toast.error("Trình duyệt không hỗ trợ lấy vị trí. Hãy dán link Google Maps.");
    if (!window.isSecureContext) return toast.error("Chỉ lấy được vị trí trên trang https (bản đã deploy). Hãy dán link Google Maps.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        setLocating(false);
        toast.success(`Đã lấy vị trí (sai số khoảng ${Math.round(pos.coords.accuracy)} m)`);
      },
      (err) => {
        setLocating(false);
        toast.error(err.code === err.PERMISSION_DENIED ? "Bạn chưa cho phép truy cập vị trí. Bật lại trong cài đặt trình duyệt." : "Không lấy được vị trí, thử lại ngoài trời hoặc dán link Google Maps.");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  function onMapsUrl(value: string) {
    setMapsUrl(value);
    const parsed = parseMapsCoords(value);
    if (parsed) setCoords(parsed);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input: CampaignInput = {
      name,
      isOpen,
      pickupNote: note,
      pickupTimeNote: timeNote,
      pickupImageKey: imageKey,
      pickupLat: coords?.lat ?? null,
      pickupLng: coords?.lng ?? null,
      pickupMapsUrl: mapsUrl,
      ...(campaign ? {} : { copyFromCampaignId: copyFrom }),
    };
    try {
      const saved = await save.mutateAsync({ id: campaign?.id, input });
      if (!campaign) setCurrentCampaignId(saved.id);
      toast.success(campaign ? "Đã lưu đợt" : `Đã tạo đợt ${saved.name}`);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const preview = imageUrl(imageKey);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{campaign ? `Sửa đợt ${campaign.name}` : "Tạo đợt bán"}</DialogTitle>
          <DialogDescription>Điểm nhận hàng hiện ở trang "Nơi nhận hàng" cho khách.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="c-name">Tên đợt</Label>
            <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Concert Hà Nội 22/11" maxLength={80} required autoComplete="off" />
          </div>
          {!campaign && campaigns.length > 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="c-copy">Sao chép món từ đợt khác</Label>
              <NativeSelect id="c-copy" value={copyFrom ?? ""} onChange={(e) => setCopyFrom(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Không sao chép, thêm món sau</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.productCount} món)
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
            Đang nhận đơn (khách đặt được trên web)
          </label>

          <fieldset className="flex flex-col gap-3 rounded-2xl border-2 border-dashed p-3">
            <legend className="px-1 font-display font-bold">Nơi nhận hàng tại concert</legend>
            <div className="flex items-center gap-3">
              {preview ? (
                <div className="relative">
                  <img src={preview} alt="Ảnh điểm nhận hàng" className="size-20 rounded-xl object-cover" />
                  <button
                    type="button"
                    onClick={() => setImageKey(null)}
                    className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-plum text-white"
                    aria-label="Bỏ ảnh"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                </div>
              ) : (
                <div className="grid size-20 place-items-center rounded-xl bg-muted text-muted-foreground">
                  <ImageIcon />
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => cameraRef.current?.click()} disabled={uploading}>
                  <CameraIcon /> Chụp ảnh
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  <ImageIcon /> {uploading ? "Đang tải…" : "Chọn ảnh"}
                </Button>
              </div>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onPickFile} />
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-note">Chỉ dẫn</Label>
              <Textarea id="c-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Ví dụ: cổng số 3, bạn mặc áo cam cầm bảng tên shop" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-time">Giờ nhận hàng</Label>
              <Input id="c-time" value={timeNote} onChange={(e) => setTimeNote(e.target.value)} maxLength={200} placeholder="Ví dụ: 14:00 đến 17:30 ngày 22/11" />
            </div>
            <div className="grid gap-1.5">
              <Label>Ghim vị trí</Label>
              <Button type="button" variant="outline" onClick={locate} disabled={locating}>
                <CrosshairIcon /> {locating ? "Đang lấy vị trí…" : "Lấy vị trí của tôi"}
              </Button>
              <Input
                value={mapsUrl}
                onChange={(e) => onMapsUrl(e.target.value)}
                placeholder="Hoặc dán link Google Maps"
                aria-label="Link Google Maps"
                inputMode="url"
                autoComplete="off"
                maxLength={500}
              />
              {coords ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <MapPinIcon className="size-3.5 text-primary" />
                  <span className="tabular-nums">
                    {coords.lat}, {coords.lng}
                  </span>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`} target="_blank" rel="noreferrer" className="font-semibold text-primary">
                    Kiểm tra
                  </a>
                  <button type="button" onClick={() => setCoords(null)} className="ml-auto font-semibold">
                    Bỏ ghim
                  </button>
                </p>
              ) : mapsUrl ? (
                <p className="text-xs text-muted-foreground">Không đọc được toạ độ từ link rút gọn. Khách vẫn mở được link, nhưng trang sẽ không có bản đồ xem trước.</p>
              ) : null}
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="submit" disabled={save.isPending || uploading || !name.trim()}>
              {campaign ? "Lưu đợt" : "Tạo đợt"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
