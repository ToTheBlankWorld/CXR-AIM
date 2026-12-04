import { Skeleton } from "@/components/ui/skeleton";

/**
 * App-router loading boundary — shown while a route segment is being
 * prepared. Mirrors the dashboard's header + panel rhythm so the
 * transition keeps the TARIS frame.
 */
export default function Loading() {
  return (
    <main
      className="min-h-screen space-y-6 p-4 md:p-6 lg:p-8"
      aria-busy="true"
      aria-label="Loading TARIS console"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-custom pb-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-44" />
          </div>
        </div>
        <Skeleton className="h-8 w-56" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
      <Skeleton className="h-72 w-full" />
      <span className="sr-only">Loading…</span>
    </main>
  );
}
