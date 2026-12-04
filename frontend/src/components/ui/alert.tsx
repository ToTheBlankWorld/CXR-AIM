import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * TARIS Alert — inline feedback block for forms and panels.
 * The border carries the semantic token; body text stays on the
 * primary text token for legibility in both themes.
 */
const alertVariants = cva(
  "relative flex w-full flex-col gap-1 rounded-lg border p-3.5 text-sm text-text-primary",
  {
    variants: {
      variant: {
        default: "border-border-custom bg-surface-secondary",
        info: "border-info-val/40 bg-info-val/10",
        success: "border-success-val/40 bg-success-val/10",
        warning: "border-warning-val/40 bg-warning-val/10",
        destructive: "border-error-val/40 bg-error-val/10",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, role = "alert", ...props }, ref) => (
  <div ref={ref} role={role} className={cn(alertVariants({ variant }), className)} {...props} />
));
Alert.displayName = "Alert";

const AlertTitle = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <p ref={ref} className={cn("text-sm font-semibold leading-none tracking-tight", className)} {...props} />
  )
);
AlertTitle.displayName = "AlertTitle";

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("text-xs leading-relaxed text-text-secondary", className)} {...props} />
));
AlertDescription.displayName = "AlertDescription";

export { Alert, AlertTitle, AlertDescription, alertVariants };
