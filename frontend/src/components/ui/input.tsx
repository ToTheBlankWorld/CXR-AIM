import * as React from "react";

import { cn } from "@/lib/utils";

/** TARIS Input — token-styled text field. Keyboard focus uses the global `:focus-visible` outline. */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-border-custom bg-surface px-3 py-1 text-sm text-text-primary transition-colors placeholder:text-text-disabled disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
