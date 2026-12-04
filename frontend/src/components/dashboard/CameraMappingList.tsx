"use client";

import React from "react";
import { Camera } from "lucide-react";

/**
 * Stage 4-A (A5): display-only lane → camera source list.
 *
 * Renders exactly the mappings the server returned from
 * `GET /api/v1/camera/mappings` (fetched by page.tsx). It deliberately
 * shows two states only — "stored mapping" and "not configured / not
 * probed" — because the backend has a single global camera service and
 * cannot report per-camera reachability (see RESOURCE-AND-CAMERA-MATRIX;
 * probing policy is a Stage 4-C decision). No online/offline badge is
 * ever fabricated here.
 */

const TOTAL_LANES = 20;

export interface CameraMappingListProps {
  mappings?: { [lane: number]: string };
  /** True when the mappings request itself failed (server unreachable). */
  error?: boolean;
}

export default function CameraMappingList({ mappings = {}, error = false }: CameraMappingListProps) {
  const lanes = Object.keys(mappings)
    .map((key) => Number(key))
    .filter((lane) => Number.isFinite(lane))
    .sort((a, b) => a - b);
  const unmappedLanes = Array.from({ length: TOTAL_LANES }, (_, i) => i + 1).filter(
    (lane) => !lanes.includes(lane)
  );

  return (
    <div className="mt-3 space-y-2 border-t border-border-custom/60 pt-3">
      <div className="flex items-center gap-2">
        <Camera className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-text-secondary">
          Stored Lane Camera Mappings
        </span>
      </div>

      {error ? (
        <p className="text-xs font-mono text-amber-500" role="status">
          Could not load the stored mappings from the server.
        </p>
      ) : lanes.length === 0 ? (
        <p className="text-xs font-mono text-text-disabled" role="status">
          No lane → camera mappings stored yet. Save a mapping to register a source.
        </p>
      ) : (
        <>
          <ul className="space-y-1">
            {lanes.map((lane) => (
              <li
                key={lane}
                className="flex items-center justify-between rounded border border-border-custom/50 bg-surface-secondary px-2 py-1 font-mono text-[11px]"
              >
                <span className="text-text-secondary">
                  Lane {String(lane).padStart(2, "0")}
                </span>
                <span className="font-bold text-text-primary">{mappings[lane]}</span>
              </li>
            ))}
          </ul>
          {unmappedLanes.length > 0 ? (
            <p className="text-[11px] font-mono text-text-disabled">
              No stored mapping (not probed):{" "}
              {unmappedLanes.map((lane) => String(lane).padStart(2, "0")).join(", ")}
            </p>
          ) : null}
        </>
      )}

      <p className="text-[11px] font-mono text-text-disabled">
        Configured sources only — camera reachability is not checked here.
      </p>
    </div>
  );
}
