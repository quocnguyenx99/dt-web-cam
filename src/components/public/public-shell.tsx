import { ArrowLeftIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Link } from "react-router";
import { usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

const DEFAULT_SHOP_NAME = "Pick merch - raspberrycardinal";

function splitShopBrand(shopName: string): { title: string; subtitle: string | null } {
  const parts = shopName.split(/\s+[-–]\s+/);
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return { title: parts[0].trim(), subtitle: parts[1].trim() };
  }
  return { title: shopName, subtitle: null };
}

/** Khung chung các trang khách: thanh trên gọn (về trang chủ hoặc quay lại tuỳ bước), nội dung rộng tối đa cỡ điện thoại. */
export function PublicShell({
  title,
  back = true,
  onBack,
  backLabel = "Về trang chủ",
  children,
  className,
}: {
  title: string;
  back?: boolean;
  onBack?: () => void;
  backLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  const shop = usePublicShop().data;
  const displayName = shop?.shopName?.trim() || DEFAULT_SHOP_NAME;
  const brand = splitShopBrand(displayName);

  useEffect(() => {
    document.title = `${title} – ${displayName}`;
  }, [title, displayName]);

  return (
    <div className="public-shell min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-md items-center gap-2 px-4">
          {back &&
            (onBack ? (
              <button
                type="button"
                onClick={onBack}
                aria-label={backLabel}
                className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-accent"
              >
                <ArrowLeftIcon className="size-5" />
              </button>
            ) : (
              <Link to="/" aria-label={backLabel} className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-accent">
                <ArrowLeftIcon className="size-5" />
              </Link>
            ))}
          <Link to="/" aria-label={`Trang chủ ${displayName}`} className="flex min-w-0 items-center gap-2.5 py-1">
            <img src="/brand/logo-mark.svg" alt="" width={34} height={34} className="size-[34px] shrink-0 rounded-[9px]" />
            <span className="min-w-0">
              <span className="block truncate font-display text-[18px] leading-[1.15] font-extrabold text-foreground">{brand.title}</span>
              {brand.subtitle && <span className="block truncate text-[11px] leading-[1.2] font-semibold text-[var(--reading-muted)]">{brand.subtitle}</span>}
            </span>
          </Link>
        </div>
      </header>
      <main className={cn("mx-auto flex w-full max-w-md min-w-0 flex-col gap-4 px-4 pt-5 pb-16", className)}>{children}</main>
    </div>
  );
}
