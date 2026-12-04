import { RefreshCw } from "lucide-react";

interface RefreshButtonProps {
  /** Re-fetches the section data. Ignored while `loading` is true. */
  onRefresh: () => void;
  /** True while the section's own fetch is in flight. */
  loading?: boolean;
  /** Visible label next to the icon. Defaults to "Refresh". */
  label?: string;
  /** Icon-only variant for compact headers (tooltip via title). */
  compact?: boolean;
  className?: string;
  title?: string;
}

/**
 * Single shared refresh affordance for every server-backed section:
 * icon + label, spinning icon while loading, and disabled while a refresh
 * is already running so duplicate requests cannot pile up.
 */
export default function RefreshButton({
  onRefresh,
  loading = false,
  label = "Refresh",
  compact = false,
  className = "",
  title,
}: RefreshButtonProps) {
  const accessibleName = title ?? (compact ? label : undefined);
  return (
    <button
      type="button"
      onClick={() => {
        if (!loading) onRefresh();
      }}
      disabled={loading}
      title={accessibleName}
      aria-label={compact ? accessibleName : undefined}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-secondary hover:bg-hover-val border border-border-custom text-[11px] font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${className}`}
    >
      <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
      {!compact && <span>{loading ? "Refreshing…" : label}</span>}
    </button>
  );
}
