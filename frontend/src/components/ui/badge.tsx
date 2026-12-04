import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/** TARIS Badge — compact status marker driven by the semantic tokens. */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider transition-colors",
  {
    variants: {
      variant: {
        default: "border-border-custom bg-surface-secondary text-text-secondary",
        primary: "border-primary/30 bg-primary/10 text-primary",
        success: "border-success-val/30 bg-success-val/10 text-success-val",
        warning: "border-warning-val/30 bg-warning-val/10 text-warning-val",
        error: "border-error-val/30 bg-error-val/10 text-error-val",
        info: "border-info-val/30 bg-info-val/10 text-info-val",
        outline: "border-border-custom bg-transparent text-text-primary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
