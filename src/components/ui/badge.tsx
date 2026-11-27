import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "text-foreground",
        pending: "border-transparent bg-butter text-[#7a5410]",
        preparing: "border-transparent bg-lavender text-info",
        ready: "border-transparent bg-mint text-success",
        delivered: "border-transparent bg-muted text-muted-foreground",
        paid: "border-transparent bg-mint text-success",
        unpaid: "border-transparent bg-pink text-accent-foreground",
        soldOut: "border-transparent bg-destructive/15 text-destructive",
        cancelled: "border-transparent bg-muted text-muted-foreground",
        new: "border-transparent bg-primary/15 text-primary",
        place: "border-transparent bg-secondary text-secondary-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
