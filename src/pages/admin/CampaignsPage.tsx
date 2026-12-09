import {
  ArrowDownIcon,
  ArrowUpIcon,
  CameraIcon,
  CrosshairIcon,
  ImageIcon,
  Loader2Icon,
  LockIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UnlockIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { CampaignInput } from "@shared/schemas";
import type { CampaignWithCounts } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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

interface DraftPhoto {
  localId: string;
  id?: number;
  imageKey: string;
  caption: string;
}

export default function CampaignsPage() {
  const { campaign: current, campaigns, isPending } = useCurrentCampaign();
  const [editing, setEditing] = useState<CampaignWithCounts | "new" | null>(null);
  const [deletingCampaign, setDeletingCampaign] = useState<CampaignWithCounts | null>(null);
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

  async function confirmDelete() {
    if (!deletingCampaign) return;
    try {
      await remove.mutateAsync(deletingCampaign.id);
      toast.success(`Đã xoá đợt ${deletingCampaign.name}`);
      setDeletingCampaign(null);
    } catch (err) {
      setDeletingCampaign(null);
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-foreground">Đợt bán</h1>
          <p className="text-sm font-medium text-muted-foreground">Mỗi concert là một đợt, có danh sách món và điểm nhận hàng riêng.</p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon /> Tạo đợt
        </Button>
      </div>

      {isPending ? (
        <Skeleton className="h-40" />
      ) : !campaigns.length ? (
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="font-bold text-foreground">Chưa có đợt bán nào</p>
          <p className="text-sm font-medium text-muted-foreground">Tạo đợt đầu tiên (ví dụ "ATVNCG2026") rồi thêm món để khách đặt hàng.</p>
          <Button onClick={() => setEditing("new")}>
            <PlusIcon /> Tạo đợt
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {campaigns.map((c) => {
            const link = mapsLink(c);
            const isCurrent = c.id === current?.id;
            const thumbKey = c.pickupPhotos[0]?.imageKey ?? c.pickupImageKey;
            const photoCount = c.pickupPhotos.length || (c.pickupImageKey ? 1 : 0);
            return (
              <Card key={c.id} className={cn("flex flex-col gap-3 p-4", isCurrent && "border-2 border-primary/50")}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-extrabold text-foreground">{c.name}</h2>
                      {c.isOpen ? <Badge variant="ready">Đang nhận đơn</Badge> : <Badge variant="outline">Đã đóng</Badge>}
                      {isCurrent && <Badge variant="place">Đang xem</Badge>}
                    </div>
                    <p className="text-sm font-semibold text-muted-foreground">
                      {c.productCount} món, {c.orderCount} đơn · Tạo {formatDate(c.createdAt)}
                    </p>
                  </div>
                  {thumbKey && (
                    <div className="relative shrink-0">
                      <img src={imageUrl(thumbKey) ?? undefined} alt="" className="size-14 rounded-xl object-cover" />
                      {photoCount > 1 && (
                        <span className="absolute right-1 bottom-1 rounded-full bg-plum/90 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                          {photoCount} ảnh
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-start gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
                  <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                  {c.pickupNote || link || photoCount > 0 ? (
                    <div className="min-w-0">
                      {c.pickupNote && <p className="break-words whitespace-pre-line font-medium text-foreground">{c.pickupNote}</p>}
                      {c.pickupTimeNote && <p className="text-xs font-medium text-muted-foreground">{c.pickupTimeNote}</p>}
                      {photoCount > 0 && <p className="text-xs font-medium text-muted-foreground">{photoCount} ảnh điểm nhận</p>}
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary">
                          Xem trên Google Maps
                        </a>
                      ) : (
                        <p className="text-xs font-medium text-muted-foreground">Chưa ghim vị trí</p>
                      )}
                    </div>
                  ) : (
                    <p className="font-medium text-muted-foreground">Chưa có điểm nhận hàng</p>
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
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-destructive"
                      onClick={() => setDeletingCampaign(c)}
                      aria-label={`Xoá đợt ${c.name}`}
                    >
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

      <ConfirmDialog
        open={deletingCampaign !== null}
        onOpenChange={(open) => !open && setDeletingCampaign(null)}
        title={`Xoá đợt "${deletingCampaign?.name ?? ""}"?`}
        description={`Đợt bán này cùng ${deletingCampaign?.productCount ?? 0} sản phẩm và dữ liệu kho liên quan sẽ bị xoá vĩnh viễn, không thể khôi phục.`}
        confirmLabel="Xoá đợt"
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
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

function initialDraftPhotos(campaign: CampaignWithCounts | null): DraftPhoto[] {
  if (!campaign) return [];
  if (campaign.pickupPhotos.length) {
    return campaign.pickupPhotos.map((p) => ({
      localId: `p-${p.id}`,
      id: p.id,
      imageKey: p.imageKey,
      caption: p.caption ?? "",
    }));
  }
  if (campaign.pickupImageKey) {
    return [{ localId: "legacy-0", imageKey: campaign.pickupImageKey, caption: "" }];
  }
  return [];
}

function CampaignDialog({ campaign, campaigns, onClose }: { campaign: CampaignWithCounts | null; campaigns: CampaignWithCounts[]; onClose: () => void }) {
  const [name, setName] = useState(campaign?.name ?? "");
  const [isOpen, setIsOpen] = useState(campaign?.isOpen ?? true);
  const [copyFrom, setCopyFrom] = useState<number | null>(campaign ? null : (campaigns[0]?.id ?? null));
  const [note, setNote] = useState(campaign?.pickupNote ?? "");
  const [timeNote, setTimeNote] = useState(campaign?.pickupTimeNote ?? "");
  const [photos, setPhotos] = useState<DraftPhoto[]>(() => initialDraftPhotos(campaign));
  const [coords, setCoords] = useState(campaign?.pickupLat != null && campaign.pickupLng != null ? { lat: campaign.pickupLat, lng: campaign.pickupLng } : null);
  const [mapsUrl, setMapsUrl] = useState(campaign?.pickupMapsUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const [locating, setLocating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const save = useSaveCampaign();

  async function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    try {
      const uploaded: DraftPhoto[] = [];
      for (const file of files) {
        const imageKey = await uploadProductImage(file);
        uploaded.push({ localId: `new-${Date.now()}-${Math.random().toString(36).slice(2)}`, imageKey, caption: "" });
      }
      setPhotos((prev) => [...prev, ...uploaded].slice(0, 30));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function movePhoto(index: number, delta: -1 | 1) {
    setPhotos((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function removePhoto(localId: string) {
    setPhotos((prev) => prev.filter((p) => p.localId !== localId));
  }

  function updateCaption(localId: string, caption: string) {
    setPhotos((prev) => prev.map((p) => (p.localId === localId ? { ...p, caption } : p)));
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
      pickupImageKey: photos[0]?.imageKey ?? null,
      pickupPhotos: photos.map((p) => ({
        ...(p.id ? { id: p.id } : {}),
        imageKey: p.imageKey,
        caption: p.caption.trim() || null,
      })),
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="admin-shell max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-bold text-foreground">{campaign ? `Sửa đợt ${campaign.name}` : "Tạo đợt bán"}</DialogTitle>
          <DialogDescription>Điểm nhận hàng và các ảnh chụp hiện ở trang "Nơi nhận hàng" cho khách.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="c-name">Tên đợt</Label>
            <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: ATVNCG2026" maxLength={80} required autoComplete="off" />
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
          <label className="flex items-center gap-2 text-sm font-bold text-foreground">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
            Đang nhận đơn (khách đặt được trên web)
          </label>

          <fieldset className="flex flex-col gap-3 rounded-2xl border-2 border-dashed p-3">
            <legend className="px-1 font-display font-bold text-foreground">Nơi nhận hàng tại concert</legend>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => cameraRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2Icon className="animate-spin" /> : <CameraIcon />} Chụp ảnh
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  <ImageIcon /> {uploading ? "Đang tải…" : "Chọn nhiều ảnh"}
                </Button>
                <span className="text-xs font-medium text-muted-foreground">{photos.length} ảnh</span>
              </div>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onPickFiles} />
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onPickFiles} />

              {photos.length > 0 && (
                <div className="flex flex-col gap-2">
                  {photos.map((photo, idx) => (
                    <div key={photo.localId} className="flex items-center gap-2 rounded-xl border bg-card p-2">
                      <img src={imageUrl(photo.imageKey) ?? undefined} alt={`Ảnh ${idx + 1}`} className="size-16 shrink-0 rounded-lg object-cover" />
                      <div className="min-w-0 flex-1">
                        <Input
                          value={photo.caption}
                          onChange={(e) => updateCaption(photo.localId, e.target.value)}
                          placeholder={`Chú thích ảnh ${idx + 1} (không bắt buộc)`}
                          maxLength={200}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={idx === 0}
                          onClick={() => movePhoto(idx, -1)}
                          aria-label="Đưa ảnh lên"
                        >
                          <ArrowUpIcon className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={idx === photos.length - 1}
                          onClick={() => movePhoto(idx, 1)}
                          aria-label="Đưa ảnh xuống"
                        >
                          <ArrowDownIcon className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-destructive"
                          onClick={() => removePhoto(photo.localId)}
                          aria-label="Xoá ảnh"
                        >
                          <XIcon className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="c-note">Chỉ dẫn / địa chỉ</Label>
              <Textarea id="c-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Ví dụ: cổng số 3, bạn mặc áo cam cầm bảng tên shop" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-time">Giờ nhận hàng</Label>
              <Input id="c-time" value={timeNote} onChange={(e) => setTimeNote(e.target.value)} maxLength={200} placeholder="Ví dụ: 14:00 đến 17:30 ngày 5/12" />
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
                <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <MapPinIcon className="size-3.5 text-primary" />
                  <span className="tabular-nums">
                    {coords.lat}, {coords.lng}
                  </span>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`} target="_blank" rel="noreferrer" className="font-bold text-primary">
                    Kiểm tra
                  </a>
                  <button type="button" onClick={() => setCoords(null)} className="ml-auto font-bold">
                    Bỏ ghim
                  </button>
                </p>
              ) : mapsUrl ? (
                <p className="text-xs font-medium text-muted-foreground">Không đọc được toạ độ từ link rút gọn. Khách vẫn mở được link, nhưng trang sẽ không có bản đồ xem trước.</p>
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
