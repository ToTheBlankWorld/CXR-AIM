"use client";

import React from "react";
import { RotateCw, Tag } from "lucide-react";
import { BACKEND_URL } from "@/config";
import { useViewRotation } from "@/lib/viewRotation";

interface TagInfo {
  camera: boolean;
  tag_count: number;
  tag_ids: number[];
  paper_ok: boolean;
}

interface CameraFeedProps {
  /** Compact chrome for the narrow sidebar variant. */
  compact?: boolean;
  /** Hide the live-tags toggle (e.g. on the shooter view). */
  allowTagFeed?: boolean;
}

/**
 * The live camera integration preview.
 *
 * Two controls sit on top of the MJPEG feed:
 *  - Rotation, owned by this preview alone (the "camera" scope of the persisted
 *    `cxr-view-rotation` store), so correcting a sideways-mounted camera here leaves the
 *    Live Target Visualizer's own angle alone. The setting survives a reload.
 *  - LIVE TAGS, which swaps the plain feed for the backend's annotated tag feed
 *    (detected AprilTags + the recovered paper quad) and polls a small JSON summary,
 *    so the operator can see whether calibration will succeed before pressing it.
 */
export default function CameraFeed({ compact = false, allowTagFeed = true }: CameraFeedProps) {
  const [rotation, cycleRotation] = useViewRotation("camera");
  const [showTags, setShowTags] = React.useState(false);
  const [tagInfo, setTagInfo] = React.useState<TagInfo | null>(null);

  const boxRef = React.useRef<HTMLDivElement | null>(null);
  const [box, setBox] = React.useState({ width: 0, height: 0 });

  // The rotated <img> has to be sized in real pixels: on a quarter turn it is laid out
  // in the pre-rotation box (axes swapped) and then rotated about its centre, so
  // percentage sizing would measure against the wrong axis.
  React.useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setBox({ width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Poll the tag summary only while the tag feed is on — the detector is not cheap.
  React.useEffect(() => {
    if (!showTags) {
      setTagInfo(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/camera/tag_debug`, { credentials: "include" });
        if (res.ok && !cancelled) setTagInfo(await res.json());
      } catch {
        // Transient fetch failures just leave the last reading on screen.
      }
    };
    poll();
    const timer = setInterval(poll, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [showTags]);

  const swapsAxes = rotation === 90 || rotation === 270;
  const imgStyle: React.CSSProperties =
    rotation === 0 || box.width === 0
      ? {}
      : {
          transform: `rotate(${rotation}deg)`,
          width: swapsAxes ? box.height : box.width,
          height: swapsAxes ? box.width : box.height,
          maxWidth: "none",
          maxHeight: "none",
          objectFit: "contain",
        };

  const streamUrl = showTags
    ? `${BACKEND_URL}/api/v1/camera/tag_stream`
    : `${BACKEND_URL}/api/v1/camera/stream`;

  const badgeText = compact ? "LIVE" : "LIVE FEED";
  const btnBase = compact
    ? "flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-mono font-bold uppercase transition"
    : "flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono font-bold uppercase transition";
  const iconSize = compact ? "w-2.5 h-2.5" : "w-3 h-3";

  return (
    <div className="space-y-1.5">
      <div
        ref={boxRef}
        className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video"
      >
        <img
          src={streamUrl}
          alt={showTags ? "Camera Tag Detection Feed" : "Camera Video Stream Feed"}
          className={rotation === 0 ? "w-full h-full object-cover" : "object-contain"}
          style={imgStyle}
        />

        <div className="absolute top-2 left-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={cycleRotation}
            title={`Rotate camera preview (currently ${rotation}°) — independent of the target visualizer`}
            className={`${btnBase} ${
              rotation !== 0
                ? "bg-neon/15 border-neon/40 text-neon"
                : "bg-black/60 border-white/15 text-gray-300 hover:text-white"
            }`}
          >
            <RotateCw className={iconSize} />
            <span>{rotation}°</span>
          </button>

          {allowTagFeed && (
            <button
              type="button"
              onClick={() => setShowTags((v) => !v)}
              title="Overlay detected AprilTags and the recovered paper quad on the live feed"
              className={`${btnBase} ${
                showTags
                  ? "bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-300"
                  : "bg-black/60 border-white/15 text-gray-300 hover:text-white"
              }`}
            >
              <Tag className={iconSize} />
              <span>{showTags ? "TAGS ON" : "LIVE TAGS"}</span>
            </button>
          )}
        </div>

        <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/60 rounded text-[11px] font-mono text-neon border border-neon/20 animate-pulse">
          {badgeText}
        </div>
      </div>

      {showTags && (
        <div className="flex items-center justify-between px-2 py-1 rounded bg-white/2 border border-white/5 text-[11px] font-mono">
          <span className="text-gray-400">
            TAGS:{" "}
            <span className={tagInfo && tagInfo.tag_count >= 3 ? "text-neon font-bold" : "text-amber-400 font-bold"}>
              {tagInfo ? tagInfo.tag_count : "—"}
            </span>
            {tagInfo && tagInfo.tag_ids.length > 0 && (
              <span className="text-gray-500"> [{tagInfo.tag_ids.join(", ")}]</span>
            )}
          </span>
          <span className={tagInfo?.paper_ok ? "text-neon font-bold" : "text-amber-400"}>
            {tagInfo?.paper_ok ? "PAPER LOCKED" : "NO PAPER LOCK"}
          </span>
        </div>
      )}
    </div>
  );
}
