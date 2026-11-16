import { ClockIcon, MapPinIcon, NavigationIcon } from "lucide-react";
import { useSearchParams } from "react-router";
import type { PublicCampaign } from "@shared/types";
import { PublicShell } from "@/components/public/public-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { imageUrl } from "@/lib/api";
import { usePublicCampaigns } from "@/lib/public-api";

export function mapsLink(c: Pick<PublicCampaign, "pickupLat" | "pickupLng" | "pickupMapsUrl">): string | null {
  if (c.pickupLat !== null && c.pickupLng !== null) return `https://www.google.com/maps/search/?api=1&query=${c.pickupLat},${c.pickupLng}`;
  return c.pickupMapsUrl;
}

/** Bản đồ xem trước bằng OpenStreetMap (không cần khoá API). */
function osmEmbed(lat: number, lng: number): string {
  const d = 0.0025;
  const bbox = [lng - d, lat - d, lng + d, lat + d].join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

export default function PickupPage() {
  const [params] = useSearchParams();
  const campaigns = usePublicCampaigns();
  const wanted = Number(params.get("dot")) || undefined;
  const c = campaigns.data?.find((x) => x.id === wanted) ?? campaigns.data?.[0];
  const link = c ? mapsLink(c) : null;
  const hasInfo = !!c && (link || c.pickupNote || c.pickupImageKey || c.pickupTimeNote);

  return (
    <PublicShell title="Nơi nhận hàng tại concert">
      <div>
        <h1 className="font-display text-2xl leading-tight font-extrabold">Nơi nhận hàng tại concert</h1>
        {c && <p className="text-muted-foreground">{c.name}</p>}
      </div>

      {campaigns.isPending ? (
        <Skeleton className="h-72 rounded-3xl" />
      ) : !hasInfo ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-6 py-12 text-center">
          <MapPinIcon className="size-8 text-primary" />
          <p className="font-semibold">Shop chưa cập nhật điểm nhận</p>
          <p className="text-sm text-muted-foreground">Gần ngày concert shop sẽ ghim vị trí ở đây.</p>
        </div>
      ) : (
        <>
          {c.pickupImageKey && <img src={imageUrl(c.pickupImageKey)!} alt="Ảnh điểm nhận hàng" className="w-full rounded-3xl object-cover" />}

          {(c.pickupNote || c.pickupTimeNote) && (
            <section className="flex flex-col gap-3 rounded-3xl bg-card p-4">
              {c.pickupTimeNote && (
                <p className="flex items-start gap-2 font-semibold">
                  <ClockIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  {c.pickupTimeNote}
                </p>
              )}
              {c.pickupNote && (
                <p className="flex items-start gap-2 whitespace-pre-wrap">
                  <MapPinIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  {c.pickupNote}
                </p>
              )}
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
            <Button asChild size="lg" className="w-full">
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
