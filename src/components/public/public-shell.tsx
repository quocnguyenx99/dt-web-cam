import { ArrowLeftIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Link } from "react-router";
import { usePublicShop } from "@/lib/public-api";
import { cn } from "@/lib/utils";

/** Khung chung các trang khách: thanh trên gọn (về trang chủ), nội dung rộng tối đa cỡ điện thoại. */
export function PublicShell({ title, back = true, children, className }: { title: string; back?: boolean; children: ReactNode; className?: string }) {
  const shop = usePublicShop().data;
  useEffect(() => {
    document.title = shop?.shopName ? `${title} – ${shop.shopName}` : title;
  }, [title, shop?.shopName]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-4">
          {back ? (
            <Link to="/" aria-label="Về trang chủ" className="-ml-2 flex size-10 items-center justify-center rounded-full hover:bg-accent">
              <ArrowLeftIcon className="size-5" />
            </Link>
          ) : (
            <img src="/icon.svg" alt="" className="size-8 rounded-xl" />
          )}
          <Link to="/" className="truncate font-display text-lg font-bold">
            {shop?.shopName ?? ""}
          </Link>
        </div>
      </header>
      <main className={cn("mx-auto flex max-w-md flex-col gap-5 px-4 pt-5 pb-16", className)}>{children}</main>
    </div>
  );
}
