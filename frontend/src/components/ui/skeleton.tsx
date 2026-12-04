import { cn } from "@/lib/utils";

/** TARIS Skeleton — pulse placeholder for pending data, on the secondary surface token. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-surface-secondary", className)}
      {...props}
    />
  );
}

export { Skeleton };
