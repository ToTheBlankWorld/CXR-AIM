"use client";

import React, { useRef, useEffect, useState, useCallback, useMemo } from "react";
import { BACKEND_URL } from "@/config";
import { useStore, Shot, Candidate } from "@/store/useStore";
import { clearSessionShotsRequest } from "@/lib/sessionActions";
import { notify } from "@/lib/notify";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { 
  Maximize2, 
  ShieldAlert, 
  Crosshair, 
  Trash2, 
  Eye, 
  EyeOff, 
  ZoomIn, 
  ZoomOut,
  Ruler
} from "lucide-react";

interface LiveTargetViewProps {
  cameraOnline: boolean;
  isCameraActive: boolean;
  pingCooldown: number;
  handlePingCamera: () => Promise<void>;
  selectedShooter?: any | null;
}

export default function LiveTargetView({
  cameraOnline,
  isCameraActive,
  pingCooldown,
  handlePingCamera,
  selectedShooter = null
}: LiveTargetViewProps) {
  const { 
    shots, 
    candidates, 
    selectedShotId, 
    setSelectedShotId, 
    baselineUrl, 
    currentFrameUrl, 
    activeSession, 
    setShots, 
    setStatistics, 
    setCurrentFrameUrl, 
    targetDefinition,
    userRole,
    minCaliber,
    maxCaliber,
    minScore,
    minConfidence,
    searchQuery
  } = useStore();

  // Tab State (Default to Real Image tab as primary live visualizer)
  const [activeTab, setActiveTab] = useState<"rectified" | "virtual" | "markings" | "calibration" | "alignment" | "diff">("markings");
  const [debugRefreshKey, setDebugRefreshKey] = useState(Date.now());

  // Workbench Viewport State (Exact replication of new detection pipeline)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformLayerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [scale, setScale] = useState<number>(1.0);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const isPanningRef = useRef<boolean>(false);
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [imgLoaded, setImgLoaded] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);
  const [imgNaturalDimensions, setImgNaturalDimensions] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [hudPos, setHudPos] = useState<{ x: number; y: number } | null>(null);

  // Markings, ES line, and Candidates Toggles
  const [showMarkings, setShowMarkings] = useState<boolean>(true);
  const [showEs, setShowEs] = useState<boolean>(true);
  const [showCandidates, setShowCandidates] = useState<boolean>(true);
  const [isClearing, setIsClearing] = useState<boolean>(false);

  // Distance measurement state
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [measurePoint1, setMeasurePoint1] = useState<{ x: number; y: number } | null>(null);
  const [measurePoint2, setMeasurePoint2] = useState<{ x: number; y: number } | null>(null);
  const [measureResult, setMeasureResult] = useState<{ distance_mm: number; distance_inches: number } | null>(null);

  // Determine active frame URL
  const activeImageUrl = currentFrameUrl || baselineUrl;

  // Determine display image URL based on active tab
  const currentBgUrl = useMemo(() => {
    if (!activeSession) {
      return activeTab === "markings" ? activeImageUrl : null;
    }
    if (activeTab === "virtual") {
      return targetDefinition?.preview_url || null;
    }
    if (activeTab === "rectified") {
      return `/static/uploads/rectified_${activeSession.id}.png?t=${debugRefreshKey}`;
    }
    if (activeTab === "calibration") {
      return `/static/uploads/debug_calibration_${activeSession.id}.jpg?t=${debugRefreshKey}`;
    }
    if (activeTab === "alignment") {
      return `/static/uploads/debug_aligned_${activeSession.id}.png?t=${debugRefreshKey}`;
    }
    if (activeTab === "diff") {
      return `/static/uploads/debug_diff_${activeSession.id}.png?t=${debugRefreshKey}`;
    }
    if (activeTab === "markings") {
      return currentFrameUrl || `/static/uploads/real_frame_${activeSession.id}.jpg?t=${debugRefreshKey}` || baselineUrl;
    }
    return activeImageUrl;
  }, [activeTab, activeSession, activeImageUrl, currentFrameUrl, baselineUrl, targetDefinition?.preview_url, debugRefreshKey]);

  // Reset tab if role loses access
  useEffect(() => {
    if (userRole === "shooter" && activeTab !== "markings" && activeTab !== "rectified" && activeTab !== "virtual") {
      setActiveTab("rectified");
    } else if (userRole === "instructor" && (activeTab === "alignment" || activeTab === "diff")) {
      setActiveTab("rectified");
    }
  }, [userRole, activeTab]);

  // Refresh image cache on shots change
  useEffect(() => {
    setDebugRefreshKey(Date.now());
    setImgError(false);
  }, [shots.length, currentFrameUrl, activeTab]);

  // Filter shots based on active session, shooter, query, score, caliber
  const currentShots = useMemo(() => {
    if (!activeSession) return [];
    
    let targetShooter = null;
    if (userRole === "shooter") {
      targetShooter = selectedShooter || "shooter";
    } else if (userRole === "instructor") {
      targetShooter = selectedShooter;
    }
    
    if (userRole === "instructor" && !targetShooter) {
      return shots;
    }
    
    if (targetShooter) {
      const shooterId = typeof targetShooter === "object" ? targetShooter.id : (typeof targetShooter === "string" ? targetShooter : "");
      if (shots.some(s => s.shooter_id)) {
        return shots.filter(s => s.shooter_id === shooterId);
      }
      if (shooterId.endsWith("-01") || shooterId.endsWith("-A")) {
        return shots.filter(s => s.shot_number % 3 === 1);
      } else if (shooterId.endsWith("-02") || shooterId.endsWith("-B")) {
        return shots.filter(s => s.shot_number % 3 === 2);
      } else if (shooterId.endsWith("-03") || shooterId.endsWith("-C")) {
        return shots.filter(s => s.shot_number % 3 === 0);
      }
    }
    return shots;
  }, [shots, activeSession, userRole, selectedShooter]);

  const filteredShots = useMemo(() => {
    return currentShots.filter((shot) => {
      if (searchQuery !== "") {
        const numStr = shot.shot_number.toString();
        const queryClean = searchQuery.trim().toLowerCase().replace("#", "");
        if (!numStr.toLowerCase().includes(queryClean)) return false;
      }

      const caliber = shot.diameter_mm !== null && shot.diameter_mm !== undefined ? shot.diameter_mm : shot.diameter_px;
      if (minCaliber !== "" && caliber < parseFloat(minCaliber)) return false;
      if (maxCaliber !== "" && caliber > parseFloat(maxCaliber)) return false;

      if (minScore !== "") {
        const scoreVal = shot.score !== null && shot.score !== undefined ? shot.score : 0;
        if (scoreVal < parseInt(minScore)) return false;
      }
      return true;
    });
  }, [currentShots, searchQuery, minCaliber, maxCaliber, minScore]);

  const filteredCandidates = useMemo(() => {
    return (candidates || []).filter((candidate, idx) => {
      if (searchQuery !== "") {
        const numStr = (idx + 1).toString();
        const candNumStr = `c${numStr}`;
        const queryClean = searchQuery.trim().toLowerCase().replace("#", "");
        if (!numStr.includes(queryClean) && !candNumStr.includes(queryClean)) return false;
      }

      const caliber = candidate.diameter_px;
      if (minCaliber !== "" && caliber < parseFloat(minCaliber)) return false;
      if (maxCaliber !== "" && caliber > parseFloat(maxCaliber)) return false;

      if (minConfidence !== "") {
        const confPercent = candidate.confidence * 100;
        if (confPercent < parseFloat(minConfidence)) return false;
      }
      return true;
    });
  }, [candidates, searchQuery, minCaliber, maxCaliber, minConfidence]);

  // =========================================================================
  // Viewport Transform & Zoom Mechanics (Replicated from new detection pipeline)
  // =========================================================================

  const fitToViewport = useCallback(() => {
    const img = imageRef.current;
    const container = containerRef.current;
    if (!img || !img.naturalWidth || !container) return;
    const containerW = container.clientWidth;
    const containerH = container.clientHeight;
    const scaleX = (containerW - 60) / img.naturalWidth;
    const scaleY = (containerH - 60) / img.naturalHeight;
    const newScale = Math.min(scaleX, scaleY, 1.0);
    const newPanX = (containerW - img.naturalWidth * newScale) / 2;
    const newPanY = (containerH - img.naturalHeight * newScale) / 2;
    setScale(newScale);
    setPanX(newPanX);
    setPanY(newPanY);
  }, []);

  const resetZoom = useCallback(() => {
    const img = imageRef.current;
    const container = containerRef.current;
    if (!img || !img.naturalWidth || !container) return;
    const containerW = container.clientWidth;
    const containerH = container.clientHeight;
    setScale(1.0);
    setPanX((containerW - img.naturalWidth) / 2);
    setPanY((containerH - img.naturalHeight) / 2);
  }, []);

  const zoomStep = useCallback((factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const cx = container.clientWidth / 2;
    const cy = container.clientHeight / 2;
    const newScale = Math.min(Math.max(0.1, scale * factor), 15.0);
    setPanX(cx - (cx - panX) * (newScale / scale));
    setPanY(cy - (cy - panY) * (newScale / scale));
    setScale(newScale);
  }, [scale, panX, panY]);

  // Keyboard shortcut listener ('F' for Fit, '1' for 1:1)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "f" || e.key === "F") {
        fitToViewport();
      } else if (e.key === "1") {
        resetZoom();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [fitToViewport, resetZoom]);

  // Handle Image Load & 1:1 Canvas Initialization
  const handleImageLoad = () => {
    const img = imageRef.current;
    if (!img || !img.naturalWidth) return;
    setImgLoaded(true);
    setImgError(false);
    setImgNaturalDimensions({ width: img.naturalWidth, height: img.naturalHeight });

    // Annotation canvas matches exact natural dimensions of image (1:1 image space)
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.style.width = `${img.naturalWidth}px`;
      canvas.style.height = `${img.naturalHeight}px`;
    }

    fitToViewport();
  };

  // Re-fit when tab changes and image loads
  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
    setMeasurePoint1(null);
    setMeasurePoint2(null);
    setMeasureResult(null);
  }, [activeTab]);

  // =========================================================================
  // Canvas Annotations Drawing (Direct 1:1 line-for-line replication)
  // =========================================================================

  const drawCanvasAnnotations = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!canvas || !img || !img.naturalWidth) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Only draw annotations on "rectified", "markings" (Real Image), or "virtual"
    if (activeTab !== "rectified" && activeTab !== "markings" && activeTab !== "virtual") {
      return;
    }

    if (!showMarkings) return;

    // Helper: Determine exact pixel coordinates for a shot on the active view
    const getShotPixelCoords = (s: Shot): { x: number; y: number } | null => {
      if (activeTab === "rectified") {
        const x = s.x_warped ?? s.x_calibrated ?? s.x_raw;
        const y = s.y_warped ?? s.y_calibrated ?? s.y_raw;
        return { x, y };
      } else if (activeTab === "markings") {
        return { x: s.x_raw, y: s.y_raw };
      } else if (activeTab === "virtual") {
        if (s.x_calibrated !== null && s.y_calibrated !== null) {
          const scaleX = img.naturalWidth / (targetDefinition?.width_mm || 500);
          const scaleY = img.naturalHeight / (targetDefinition?.height_mm || 500);
          return { x: s.x_calibrated * scaleX, y: s.y_calibrated * scaleY };
        }
        return null;
      }
      return null;
    };

    // Virtual Target Blueprint overlay (Only drawn in "virtual" tab)
    if (activeTab === "virtual" && targetDefinition) {
      const mmToPxX = img.naturalWidth / (targetDefinition.width_mm || 500);
      const mmToPxY = img.naturalHeight / (targetDefinition.height_mm || 500);

      // Scoring regions
      if (targetDefinition.scoring_regions && targetDefinition.scoring_regions.length > 0) {
        targetDefinition.scoring_regions.forEach((region: any) => {
          const rx = region.x_min_mm * mmToPxX;
          const ry = region.y_min_mm * mmToPxY;
          const rw = (region.x_max_mm - region.x_min_mm) * mmToPxX;
          const rh = (region.y_max_mm - region.y_min_mm) * mmToPxY;

          ctx.strokeStyle = "rgba(99, 102, 241, 0.45)";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(rx, ry, rw, rh);

          ctx.fillStyle = "rgba(99, 102, 241, 0.85)";
          ctx.font = "bold 11px monospace";
          ctx.fillText(`${region.name || "Zone"} (${region.value} pts)`, rx + 4, ry + 12);
        });
      }

      // Bullseyes
      if (targetDefinition.bullseyes && targetDefinition.bullseyes.length > 0) {
        targetDefinition.bullseyes.forEach((bullseye: any) => {
          const cx = bullseye.center_x_mm * mmToPxX;
          const cy = bullseye.center_y_mm * mmToPxY;

          ctx.strokeStyle = "rgba(239, 68, 68, 0.6)";
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(cx - 10, cy);
          ctx.lineTo(cx + 10, cy);
          ctx.moveTo(cx, cy - 10);
          ctx.lineTo(cx, cy + 10);
          ctx.stroke();

          if (bullseye.rings) {
            bullseye.rings.forEach((ring: any) => {
              const r = ring.outer_radius_mm * mmToPxX;
              ctx.strokeStyle = "rgba(16, 185, 129, 0.45)";
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.arc(cx, cy, r, 0, Math.PI * 2);
              ctx.stroke();
            });
          }
        });
      }
    }

    // Filter valid shots (bullets outside silhouette are rejected by pipeline)
    const validShots = filteredShots.filter((s) => s.is_valid);

    // 1. Draw Active Bullets (center dot, caliber ring, new pulse ring, shadow label)
    validShots.forEach((r, idx) => {
      const coords = getShotPixelCoords(r);
      if (!coords) return;
      const { x: sx, y: sy } = coords;

      const isSelected = r.id === selectedShotId;
      const isLatest = idx === validShots.length - 1;
      const isYolo = (r as any).is_yolo !== undefined ? (r as any).is_yolo : (r.confidence >= 0.20 || !r.detection);

      let calRad = 10;
      if (r.diameter_px && r.diameter_px > 0) {
        calRad = Math.max(3, r.diameter_px / 2);
      } else if (r.diameter_mm) {
        const pxPerMm = (targetDefinition?.width_mm && img.naturalWidth) ? (img.naturalWidth / targetDefinition.width_mm) : 2.0;
        calRad = Math.max(3, (r.diameter_mm / 2) * pxPerMm);
      }

      // Center dot (radius 3, #00ff00)
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#00ff00";
      ctx.fill();

      // Caliber ring (lineWidth 2, stroke #00ff00 for YOLO, #ff9900 for Shape)
      ctx.beginPath();
      ctx.arc(sx, sy, calRad, 0, Math.PI * 2);
      ctx.strokeStyle = isYolo ? "#00ff00" : "#ff9900";
      ctx.lineWidth = 2;
      ctx.stroke();

      // New shot pulse ring (#ffff00, lineWidth 2)
      if (isLatest) {
        ctx.beginPath();
        ctx.arc(sx, sy, calRad + 6, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffff00";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Selection / Hover ring (#ff5555, lineWidth 2.5)
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(sx, sy, calRad + 8, 0, Math.PI * 2);
        ctx.strokeStyle = "#ff5555";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // Label text with black shadow outline (#displayShotId:score_p)
      const displayShotId = r.shot_number;
      const scoreVal = r.score !== null && r.score !== undefined ? `${r.score}p` : "";
      const label = scoreVal ? `#${displayShotId}:${scoreVal}` : `#${displayShotId}`;
      ctx.font = "bold 13px sans-serif";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
      ctx.strokeText(label, sx - 18, sy - 10);
      ctx.fillStyle = isYolo ? "#50fa7b" : "#ffb86c";
      ctx.fillText(label, sx - 18, sy - 10);
    });

    // 2. Draw Extreme Spread Line if 2 or more active impacts
    if (showEs && validShots.length >= 2) {
      let maxDist = 0;
      let pair: [{ x: number; y: number; shot: Shot }, { x: number; y: number; shot: Shot }] | null = null;

      for (let i = 0; i < validShots.length; i++) {
        for (let j = i + 1; j < validShots.length; j++) {
          const c1 = getShotPixelCoords(validShots[i]);
          const c2 = getShotPixelCoords(validShots[j]);
          if (!c1 || !c2) continue;
          const d = Math.hypot(c1.x - c2.x, c1.y - c2.y);
          if (d > maxDist) {
            maxDist = d;
            pair = [{ ...c1, shot: validShots[i] }, { ...c2, shot: validShots[j] }];
          }
        }
      }

      if (pair && maxDist > 0) {
        const [p1, p2] = pair;
        const calRad = (p1.shot.diameter_px ? p1.shot.diameter_px / 2 : 10);

        // 5px Black outline line
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = 5;
        ctx.stroke();

        // 2px Cyan line (#00d7ff)
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = "#00d7ff";
        ctx.lineWidth = 2;
        ctx.stroke();

        // Cyan end rings
        [p1, p2].forEach((p) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, calRad + 5, 0, Math.PI * 2);
          ctx.strokeStyle = "#00d7ff";
          ctx.lineWidth = 2;
          ctx.stroke();
        });

        // Compute mm and in
        let esMm = 0;
        if (p1.shot.x_calibrated !== null && p1.shot.y_calibrated !== null && p2.shot.x_calibrated !== null && p2.shot.y_calibrated !== null) {
          esMm = Math.hypot(p1.shot.x_calibrated - p2.shot.x_calibrated, p1.shot.y_calibrated - p2.shot.y_calibrated);
        } else {
          const pxPerMm = (img.naturalWidth / (targetDefinition?.width_mm || 500)) || 2.0;
          esMm = maxDist / pxPerMm;
        }
        const esIn = esMm / 25.4;
        const esLabel = `ES: ${esMm.toFixed(1)}mm (${esIn.toFixed(2)}in)`;

        // Midpoint ES label pill badge
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        ctx.font = "bold 11px sans-serif";
        const txtMetrics = ctx.measureText(esLabel);
        const txtW = txtMetrics.width;

        ctx.fillStyle = "rgba(20, 20, 25, 0.9)";
        ctx.fillRect(midX - txtW / 2 - 6, midY - 14, txtW + 12, 20);
        ctx.strokeStyle = "#00d7ff";
        ctx.lineWidth = 1;
        ctx.strokeRect(midX - txtW / 2 - 6, midY - 14, txtW + 12, 20);

        ctx.fillStyle = "#00ffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(esLabel, midX, midY - 4);
      }
    }

    // 3. Draw Unverified Candidates (Only in Real Image and Rectified tabs for non-shooters)
    if (showCandidates && filteredCandidates && filteredCandidates.length > 0 && userRole !== "shooter" && !selectedShooter) {
      filteredCandidates.forEach((candidate, idx) => {
        if (candidate.is_verified) return;
        const cx = activeTab === "rectified" ? (candidate.x_warped ?? candidate.x_raw) : candidate.x_raw;
        const cy = activeTab === "rectified" ? (candidate.y_warped ?? candidate.y_raw) : candidate.y_raw;
        const cRad = candidate.diameter_px ? candidate.diameter_px / 2 : 8;

        ctx.beginPath();
        ctx.arc(cx, cy, cRad, 0, Math.PI * 2);
        ctx.strokeStyle = "#f97316";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "rgba(249, 115, 22, 0.15)";
        ctx.fill();

        const cLabel = `C${idx + 1}`;
        ctx.font = "bold 11px sans-serif";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
        ctx.strokeText(cLabel, cx - 12, cy - 8);
        ctx.fillStyle = "#ffb86c";
        ctx.fillText(cLabel, cx - 12, cy - 8);
      });
    }

    // 4. Distance Measurement Overlay
    if (measurePoint1) {
      ctx.beginPath();
      ctx.arc(measurePoint1.x, measurePoint1.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "left";
      ctx.fillText("P1", measurePoint1.x + 6, measurePoint1.y - 2);
    }

    if (measurePoint2) {
      ctx.beginPath();
      ctx.arc(measurePoint2.x, measurePoint2.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "left";
      ctx.fillText("P2", measurePoint2.x + 6, measurePoint2.y - 2);
    }

    if (measurePoint1 && measurePoint2) {
      ctx.beginPath();
      ctx.moveTo(measurePoint1.x, measurePoint1.y);
      ctx.lineTo(measurePoint2.x, measurePoint2.y);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      const midX = (measurePoint1.x + measurePoint2.x) / 2;
      const midY = (measurePoint1.y + measurePoint2.y) / 2;

      let labelText = "";
      if (measureResult) {
        labelText = `${measureResult.distance_mm.toFixed(1)} mm (${measureResult.distance_inches.toFixed(2)} in)`;
      } else {
        const pxDist = Math.hypot(measurePoint1.x - measurePoint2.x, measurePoint1.y - measurePoint2.y);
        const pxPerMm = (img.naturalWidth / (targetDefinition?.width_mm || 500)) || 2.0;
        const distMm = pxDist / pxPerMm;
        labelText = `${distMm.toFixed(1)} mm (${(distMm / 25.4).toFixed(2)} in)`;
      }

      ctx.font = "bold 10px monospace";
      const textMetrics = ctx.measureText(labelText);
      const padding = 6;

      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(midX - textMetrics.width / 2 - padding, midY - 12, textMetrics.width + padding * 2, 20);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1;
      ctx.strokeRect(midX - textMetrics.width / 2 - padding, midY - 12, textMetrics.width + padding * 2, 20);

      ctx.fillStyle = "#f59e0b";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, midX, midY - 2);
    }
  }, [
    filteredShots,
    selectedShotId,
    showMarkings,
    showEs,
    showCandidates,
    filteredCandidates,
    activeTab,
    targetDefinition,
    userRole,
    selectedShooter,
    measurePoint1,
    measurePoint2,
    measureResult
  ]);

  // Redraw annotations on any state change. `imgNaturalDimensions` matters:
  // replacing the image (a new shot refreshes the frame URL) resets the
  // canvas via `canvas.width`, and without this dependency the marks stay
  // cleared until some other state (role, tab, toggles) changes.
  useEffect(() => {
    drawCanvasAnnotations();
  }, [drawCanvasAnnotations, imgLoaded, imgNaturalDimensions]);

  // =========================================================================
  // Pointer & Interaction Handlers (Pan, Wheel Zoom, Hit-test, Measure)
  // =========================================================================

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") || (e.target as HTMLElement).closest(".viewport-hud")) return;

    if (measureMode) {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const clickX = Math.round((e.clientX - rect.left - panX) / scale);
      const clickY = Math.round((e.clientY - rect.top - panY) / scale);

      if (!measurePoint1) {
        setMeasurePoint1({ x: clickX, y: clickY });
        setMeasurePoint2(null);
        setMeasureResult(null);
      } else {
        setMeasurePoint2({ x: clickX, y: clickY });
        if (activeSession) {
          const isWarped = activeTab === "rectified";
          fetch(
            `${BACKEND_URL}/api/v1/camera/measure-distance?session_id=${activeSession.id}&x1=${measurePoint1.x}&y1=${measurePoint1.y}&x2=${clickX}&y2=${clickY}&is_warped=${isWarped}`,
            { credentials: "include", method: "POST" }
          )
            .then(res => res.ok ? res.json() : null)
            .then(data => {
              if (data) setMeasureResult(data);
            })
            .catch(err => console.error("Measurement error:", err));
        }
      }
      return;
    }

    // Start Drag Panning
    isPanningRef.current = true;
    setIsPanning(true);
    panStartRef.current = { x: e.clientX - panX, y: e.clientY - panY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseImgX = Math.round((e.clientX - rect.left - panX) / scale);
    const mouseImgY = Math.round((e.clientY - rect.top - panY) / scale);
    setHudPos({ x: mouseImgX, y: mouseImgY });

    if (isPanningRef.current) {
      setPanX(e.clientX - panStartRef.current.x);
      setPanY(e.clientY - panStartRef.current.y);
      return;
    }

    if (measureMode) return;

    // Hover hit-testing for shots
    if (activeTab === "markings" || activeTab === "rectified" || activeTab === "virtual") {
      let closestId: string | null = null;
      let minDist = 30;

      filteredShots.forEach((shot) => {
        if (!shot.is_valid) return;
        let sx: number | null = null;
        let sy: number | null = null;

        if (activeTab === "rectified") {
          sx = shot.x_warped ?? shot.x_calibrated ?? shot.x_raw;
          sy = shot.y_warped ?? shot.y_calibrated ?? shot.y_raw;
        } else if (activeTab === "markings") {
          sx = shot.x_raw;
          sy = shot.y_raw;
        } else if (activeTab === "virtual") {
          if (shot.x_calibrated !== null && shot.y_calibrated !== null && imageRef.current && targetDefinition) {
            const scaleX = imageRef.current.naturalWidth / (targetDefinition.width_mm || 500);
            const scaleY = imageRef.current.naturalHeight / (targetDefinition.height_mm || 500);
            sx = shot.x_calibrated * scaleX;
            sy = shot.y_calibrated * scaleY;
          }
        }

        if (sx !== null && sy !== null) {
          const d = Math.hypot(mouseImgX - sx, mouseImgY - sy);
          const threshold = Math.max(16, 28 / scale);
          if (d < threshold && d < minDist) {
            minDist = d;
            closestId = shot.id;
          }
        }
      });

      if (closestId !== selectedShotId) {
        setSelectedShotId(closestId);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    isPanningRef.current = false;
    setIsPanning(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (err) {}
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
    const newScale = Math.min(Math.max(0.1, scale * zoomFactor), 15.0);

    setPanX(mouseX - (mouseX - panX) * (newScale / scale));
    setPanY(mouseY - (mouseY - panY) * (newScale / scale));
    setScale(newScale);
  };

  const handleClearMeasure = () => {
    setMeasureMode(false);
    setMeasurePoint1(null);
    setMeasurePoint2(null);
    setMeasureResult(null);
  };

  const handleClearShots = async () => {
    if (!activeSession) return;
    const confirmed = await confirmDialog({
      title: "Clear shot markings?",
      description: "Every shot marking in this session will be removed from the target and the shot table. Capture data on the workstation is cleared as well.",
      confirmLabel: "Clear markings",
      tone: "danger",
    });
    if (!confirmed) return;
    setIsClearing(true);
    try {
      const outcome = await clearSessionShotsRequest(activeSession.id);
      if (outcome.ok) {
        setShots([]);
        setCurrentFrameUrl(null);
        setStatistics({
          total_shots: 0,
          average_diameter_px: 0.0,
          largest_diameter_px: 0.0,
          smallest_diameter_px: 0.0,
          last_shot_time: null,
          session_status: activeSession.status,
          camera_status: "online"
        });
      } else {
        notify.error(
          "Shot markings were not cleared",
          outcome.status === null
            ? "The workstation could not be reached (network error)."
            : `The server rejected the request (HTTP ${outcome.status}).`
        );
      }
    } finally {
      setIsClearing(false);
    }
  };

  // =========================================================================
  // Render
  // =========================================================================

  return (
    <div className="glass-panel p-5 flex flex-col items-center justify-between h-fit w-full">
      {/* Top Tabs */}
      {userRole === "shooter" ? (
        <div className="grid grid-cols-3 w-full gap-2 mb-3">
          <button
            type="button"
            onClick={() => setActiveTab("rectified")}
            disabled={!activeSession}
            className={`py-2 text-center font-mono text-xs uppercase font-bold tracking-wider rounded-lg transition border ${
              !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
            } ${
              activeTab === "rectified"
                ? "bg-neon/15 text-neon border-neon shadow-md"
                : "bg-surface-secondary text-text-disabled border-border-custom hover:text-text-primary hover:bg-surface-secondary"
            }`}
          >
            Adjusted View
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("virtual")}
            disabled={!activeSession}
            className={`py-2 text-center font-mono text-xs uppercase font-bold tracking-wider rounded-lg transition border ${
              !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
            } ${
              activeTab === "virtual"
                ? "bg-neon/15 text-neon border-neon shadow-md"
                : "bg-surface-secondary text-text-disabled border-border-custom hover:text-text-primary hover:bg-surface-secondary"
            }`}
          >
            Virtual Target
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("markings")}
            className={`py-2 text-center font-mono text-xs uppercase font-bold tracking-wider rounded-lg transition border ${
              activeTab === "markings"
                ? "bg-neon/15 text-neon border-neon shadow-md"
                : "bg-surface-secondary text-text-disabled border-border-custom hover:text-text-primary hover:bg-surface-secondary"
            }`}
          >
            Real Image
          </button>
        </div>
      ) : (
        <>
          <div className="flex justify-between items-center w-full mb-3">
            <div className="flex items-center gap-2">
              <Crosshair className="w-5 h-5 text-neon" />
              <h3 className="text-base font-bold tracking-wider uppercase">Live Target Visualizer</h3>
            </div>
            {activeSession && shots.length > 0 && userRole === "technician" && (
              <button
                type="button"
                onClick={handleClearShots}
                disabled={isClearing}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-error-val/15 border border-red-500/20 hover:bg-red-900/40 transition text-error-val text-xs font-mono"
                title="Clear all shot markings"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>CLEAR MARKS</span>
              </button>
            )}
          </div>

          <div className="flex w-full border-b border-divider-custom mb-3 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab("markings")}
              className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                activeTab === "markings"
                  ? "text-neon border-neon bg-alternate"
                  : "text-text-disabled hover:text-text-secondary border-transparent"
              }`}
            >
              Real Image
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("calibration")}
              disabled={!activeSession}
              className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
              } ${
                activeTab === "calibration"
                  ? "text-neon border-neon bg-alternate"
                  : "text-text-disabled hover:text-text-secondary border-transparent"
              }`}
            >
              Calibration
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("rectified")}
              disabled={!activeSession}
              className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
              } ${
                activeTab === "rectified"
                  ? "text-neon border-neon bg-alternate"
                  : "text-text-disabled hover:text-text-secondary border-transparent"
              }`}
            >
              Adjusted View
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("virtual")}
              disabled={!activeSession}
              className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
              } ${
                activeTab === "virtual"
                  ? "text-neon border-neon bg-alternate"
                  : "text-text-disabled hover:text-text-secondary border-transparent"
              }`}
            >
              Virtual Target
            </button>
            {userRole === "technician" && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("alignment")}
                  disabled={!activeSession}
                  className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                    !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
                  } ${
                    activeTab === "alignment"
                      ? "text-neon border-neon bg-alternate"
                      : "text-text-disabled hover:text-text-secondary border-transparent"
                  }`}
                >
                  ORB Alignment
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("diff")}
                  disabled={!activeSession}
                  className={`flex-1 py-1.5 text-center font-mono text-[11px] uppercase font-bold tracking-wider transition border-b-2 ${
                    !activeSession ? "opacity-30 cursor-not-allowed border-transparent" : ""
                  } ${
                    activeTab === "diff"
                      ? "text-neon border-neon bg-alternate"
                      : "text-text-disabled hover:text-text-secondary border-transparent"
                  }`}
                >
                  Diff Binary Map
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Sub-header Toolbar (Ping camera, Marks controls, Zoom controls) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 w-full mb-3">
        {/* Ping Camera */}
        <button
          type="button"
          onClick={handlePingCamera}
          disabled={pingCooldown > 0}
          className={`flex items-center gap-2 px-3 py-1.5 bg-alternate hover:bg-surface-secondary border rounded-lg text-xs font-mono font-bold transition duration-150 disabled:opacity-40 disabled:cursor-not-allowed ${
            cameraOnline || isCameraActive
              ? "text-success-val border-emerald-500/30 hover:border-emerald-500/50"
              : "text-error-val border-red-500/30 hover:border-red-500/50"
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-400 animate-pulse" : "bg-red-400"}`} />
          <span>PING CAMERA {pingCooldown > 0 ? `(${pingCooldown}s)` : ""}</span>
        </button>

        {/* Viewport & Annotations Controls */}
        <div className="flex items-center gap-1.5">
          {/* Candidates Toggle */}
          {activeTab === "markings" && activeSession && userRole !== "shooter" && !selectedShooter && (
            <button
              type="button"
              onClick={() => setShowCandidates(!showCandidates)}
              className={`px-2 py-1 rounded border transition text-[11px] font-mono font-bold uppercase ${
                showCandidates
                  ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                  : "bg-surface-secondary border-divider-custom text-text-disabled hover:text-text-primary"
              }`}
              title="Toggle candidate proposals"
            >
              <span>{showCandidates ? "Hide Cand." : "Show Cand."}</span>
            </button>
          )}

          {/* Extreme Spread (ES) Toggle */}
          {(activeTab === "rectified" || activeTab === "markings" || activeTab === "virtual") && (
            <button
              type="button"
              onClick={() => setShowEs(!showEs)}
              className={`px-2 py-1 rounded border transition text-[11px] font-mono font-bold uppercase ${
                showEs
                  ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                  : "bg-surface-secondary border-divider-custom text-text-disabled hover:text-text-primary"
              }`}
              title="Toggle Extreme Spread (ES) line"
            >
              <span>{showEs ? "ES ON" : "ES OFF"}</span>
            </button>
          )}

          {/* Measure Mode */}
          {(activeTab === "markings" || activeTab === "rectified") && (
            <button
              type="button"
              onClick={() => {
                if (measureMode) handleClearMeasure();
                else setMeasureMode(true);
              }}
              className={`px-2 py-1 rounded border transition text-[11px] font-mono font-bold uppercase ${
                measureMode
                  ? "bg-amber-500/20 border-amber-400/40 text-amber-400"
                  : "bg-surface-secondary border-divider-custom text-text-disabled hover:text-text-primary"
              }`}
              title="Measure distance between two points on target"
            >
              <span>{measureMode ? "MEASURING..." : "MEASURE"}</span>
            </button>
          )}

          {measureResult && (
            <button
              type="button"
              onClick={handleClearMeasure}
              className="px-2 py-1 rounded border transition text-[11px] font-mono font-bold uppercase bg-error-val/15 border-red-500/20 text-error-val"
              title="Clear measurement"
            >
              <span>CLEAR</span>
            </button>
          )}

          {/* Markings Overlay Toggle */}
          {(activeTab === "markings" || activeTab === "virtual" || activeTab === "rectified") && (
            <button
              type="button"
              onClick={() => setShowMarkings(!showMarkings)}
              className={`px-2 py-1 rounded border transition text-[11px] font-mono font-bold uppercase ${
                showMarkings
                  ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400"
                  : "bg-surface-secondary border-divider-custom text-text-disabled hover:text-text-primary"
              }`}
              title="Toggle markings overlay"
            >
              <span>{showMarkings ? "Marks On" : "Marks Off"}</span>
            </button>
          )}

          {/* Zoom Control Group */}
          <div className="flex items-center gap-1 bg-surface-secondary px-1.5 py-0.5 rounded border border-divider-custom">
            <button
              type="button"
              onClick={() => zoomStep(0.85)}
              className="p-1 rounded text-text-disabled hover:text-text-primary hover:bg-alternate transition"
              title="Zoom Out (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono text-text-disabled min-w-[34px] text-center select-none">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => zoomStep(1.15)}
              className="p-1 rounded text-text-disabled hover:text-text-primary hover:bg-alternate transition"
              title="Zoom In (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToViewport}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-alternate text-text-disabled hover:text-text-primary transition"
              title="Fit to Viewport (F)"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={resetZoom}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-alternate text-text-disabled hover:text-text-primary transition"
              title="Reset Zoom 1:1"
            >
              1:1
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Workbench Canvas Viewport */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className={`canvas-container w-full h-[640px] rounded-lg border border-[#2a2b36] select-none relative ${
          measureMode ? "cursor-crosshair" : isPanning ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        {currentBgUrl && !imgError ? (
          <div
            ref={transformLayerRef}
            className="transform-layer"
            style={{
              transform: `translate(${panX}px, ${panY}px) scale(${scale})`,
              transformOrigin: "0 0"
            }}
          >
            <div className="single-view relative inline-block">
              <img
                ref={imageRef}
                src={currentBgUrl.startsWith("http") ? currentBgUrl : `${BACKEND_URL}${currentBgUrl}`}
                alt={activeTab}
                onLoad={handleImageLoad}
                onError={() => setImgError(true)}
                className="block select-none pointer-events-none"
                draggable={false}
              />
              <canvas
                ref={canvasRef}
                className="annotation-canvas"
              />
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <ShieldAlert className="w-10 h-10 text-amber-500 mb-3" />
            <h4 className="text-sm font-semibold text-text-primary uppercase tracking-wider font-mono">
              {activeTab === "calibration"
                ? "No Calibration Image"
                : activeTab === "rectified"
                ? "No Adjusted View"
                : "Awaiting Target Baseline"}
            </h4>
            <p className="text-xs text-text-disabled mt-1 max-w-[280px]">
              {activeTab === "calibration"
                ? "Calibrate the camera or upload a baseline image first to detect target corners and AprilTags."
                : activeTab === "rectified"
                ? "Calibrate the target or run detection to generate the perspective-rectified view."
                : "Upload or capture a target baseline image to initialize the computer vision pipeline."}
            </p>
          </div>
        )}

        {/* Viewport HUD Overlay (Replicated from workbench) */}
        <div className="viewport-hud absolute bottom-3 left-3 bg-[#18181b]/85 backdrop-blur-md border border-white/10 px-3 py-1.5 rounded font-mono text-[11px] text-gray-300 flex items-center gap-2 pointer-events-none z-10 shadow-lg">
          <span className="text-[#00e5ff] font-bold flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00e5ff] animate-pulse" />
            Workbench Active
          </span>
          <span className="text-gray-600">|</span>
          <span>{imgNaturalDimensions.width > 0 ? `Res: ${imgNaturalDimensions.width}x${imgNaturalDimensions.height}` : "Res: -- x --"}</span>
          <span className="text-gray-600">|</span>
          <span>{hudPos ? `X: ${hudPos.x}, Y: ${hudPos.y}` : "X: --, Y: --"}</span>
          <span className="text-gray-600">|</span>
          <span>Zoom: {Math.round(scale * 100)}%</span>
          <span className="text-gray-600">|</span>
          <span className="text-gray-400 text-[10px]">Pan: Drag | Zoom: Wheel | Fit: F</span>
        </div>
      </div>
    </div>
  );
}
