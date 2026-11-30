import { ClockIcon, MapPinIcon, NavigationIcon } from "lucide-react";
import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { safeHttpUrl } from "@shared/schemas";
import type { PublicCampaign } from "@shared/types";
import { PublicShell } from "@/components/public/public-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { imageUrl } from "@/lib/api";
import { usePublicCampaigns } from "@/lib/public-api";

export function mapsLink(c: Pick<PublicCampaign, "pickupLat" | "pickupLng" | "pickupMapsUrl">): string | null {
  if (c.pickupLat !== null && c.pickupLng !== null) return `https://www.google.com/maps/search/?api=1&query=${c.pickupLat},${c.pickupLng}`;
  return safeHttpUrl(c.pickupMapsUrl);
}

/** Bản đồ xem trước bằng OpenStreetMap (không cần khoá API). */
function osmEmbed(lat: number, lng: number): string {
  const d = 0.0025;
  const bbox = [lng - d, lat - d, lng + d, lat + d].join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

export default function PickupPage() {
  const [params] = useSearchParams();
  const campaigns = usePublicCampaigns({ refetchOnFocus: true });
  const wanted = Number(params.get("dot")) || undefined;
  const c = campaigns.data?.find((x) => x.id === wanted) ?? campaigns.data?.[0];

  // Đảm bảo tải lại ảnh và vị trí mới nhất khi khách quay lại tab trên điện thoại
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void campaigns.refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [campaigns]);

  const link = c ? mapsLink(c) : null;
  const photos = c?.pickupPhotos?.length
    ? c.pickupPhotos
    : c?.pickupImageKey
      ? [{ id: 0, campaignId: c.id, imageKey: c.pickupImageKey, caption: null, sortOrder: 0, createdAt: 0 }]
      : [];
  const hasInfo = !!c && (link || c.pickupNote || c.pickupTimeNote || photos.length > 0);

  return (
    <PublicShell title="Nơi nhận hàng tại concert">
      <div>
        <h1 className="font-display text-2xl leading-tight font-extrabold text-foreground">Nơi nhận hàng tại concert</h1>
        {c && <p className="font-semibold text-[var(--reading-muted)]">{c.name}</p>}
      </div>

      {campaigns.isPending ? (
        <Skeleton className="h-72 rounded-3xl" />
      ) : !hasInfo ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-6 py-12 text-center">
          <MapPinIcon className="size-8 text-primary" />
          <p className="font-bold text-foreground">Shop chưa cập nhật điểm nhận</p>
          <p className="text-sm font-medium text-[var(--reading-muted)]">Gần ngày concert shop sẽ ghim vị trí ở đây.</p>
        </div>
      ) : (
        <>
          {(c.pickupNote || c.pickupTimeNote) && (
            <section className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4 text-foreground">
              {c.pickupTimeNote && (
                <p className="flex items-start gap-2 font-bold">
                  <ClockIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  {c.pickupTimeNote}
                </p>
              )}
              {c.pickupNote && (
                <p className="flex items-start gap-2 font-medium whitespace-pre-wrap">
                  <MapPinIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  {c.pickupNote}
                </p>
              )}
            </section>
          )}

          {photos.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Ảnh điểm nhận hàng">
              {photos.map((photo, idx) => {
                const src = imageUrl(photo.imageKey);
                if (!src) return null;
                return (
                  <figure key={photo.id || photo.imageKey} className="overflow-hidden rounded-3xl border border-border bg-card">
                    <img
                      src={src}
                      alt={photo.caption || `Ảnh điểm nhận hàng ${idx + 1}`}
                      loading="lazy"
                      className="w-full object-cover"
                    />
                    {photo.caption && <figcaption className="px-4 py-2.5 text-sm font-semibold text-foreground">{photo.caption}</figcaption>}
                  </figure>
                );
              })}
            </section>
          )}

          {c.pickupLat !== null && c.pickupLng !== null && (
            <iframe
              title="Bản đồ điểm nhận hàng"
              src={osmEmbed(c.pickupLat, c.pickupLng)}
              className="aspect-[4/3] w-full rounded-3xl border-2 bg-muted"
              loading="lazy"
            />
          )}

          {link && (
            <Button asChild size="lg" className="w-full font-bold">
              <a href={link} target="_blank" rel="noreferrer">
                <NavigationIcon /> Mở Google Maps chỉ đường
              </a>
            </Button>
          )}
        </>
      )}
    </PublicShell>
  );
}
