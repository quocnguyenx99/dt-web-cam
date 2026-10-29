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
        preparing: "border-warning/50 bg-warning/15 text-[oklch(0.45_0.1_70)]",
        ready: "border-info/40 bg-info/10 text-info",
        delivered: "border-success/40 bg-success/10 text-success",
        paid: "border-success/40 bg-success/10 text-success",
        unpaid: "border-destructive/30 bg-destructive/10 text-destructive",
        cancelled: "border-transparent bg-muted text-muted-foreground",
        new: "border-transparent bg-primary/15 text-primary",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
