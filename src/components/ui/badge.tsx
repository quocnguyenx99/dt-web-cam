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
        pending: "border-transparent bg-butter text-[#713f12] font-semibold",
        preparing: "border-transparent bg-lavender text-info font-semibold",
        ready: "border-transparent bg-mint text-success font-semibold",
        delivered: "border-transparent bg-muted text-muted-foreground font-semibold",
        paid: "border-success/50 bg-mint text-success font-bold",
        unpaid: "border-warning/60 bg-butter text-warning font-bold",
        soldOut: "border-transparent bg-destructive/15 text-destructive font-semibold",
        cancelled: "border-transparent bg-muted text-muted-foreground font-semibold",
        new: "border-transparent bg-primary/15 text-primary font-semibold",
        place: "border-transparent bg-secondary text-secondary-foreground font-semibold",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
