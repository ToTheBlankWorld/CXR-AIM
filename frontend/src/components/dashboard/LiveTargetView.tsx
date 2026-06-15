"use client";

import React, { useRef, useEffect, useState } from "react";
import { useStore, Shot } from "@/store/useStore";
import { Maximize2, ShieldAlert, Crosshair, Trash2, LayoutGrid, Layers, Image as ImageIcon, Binary, Eye, Scan } from "lucide-react";

type ViewMode = "overlay" | "calibration" | "baseline" | "current" | "difference" | "grid";

export default function LiveTargetView() {
  const { 
    shots, 
    selectedShotId, 
    setSelectedShotId, 
    baselineUrl, 
    currentFrameUrl, 
    differenceUrl,
    activeSession,
    setShots,
    setStatistics,
    setCurrentFrameUrl,
    setDifferenceUrl,
    projectedZones,
    showZones,
    setShowZones
  } = useStore();

  const [viewMode, setViewMode] = useState<ViewMode>("overlay");
  const [isClearing, setIsClearing] = useState(false);
  const [calibTs, setCalibTs] = useState(Date.now());
  const [calibError, setCalibError] = useState(false);

  // Refresh the calibration debug image whenever the baseline or aligned zones change.
  useEffect(() => {
    setCalibTs(Date.now());
    setCalibError(false);
  }, [baselineUrl, projectedZones]);

  const handleClearShots = async () => {
    if (!activeSession) return;
    if (!confirm("Are you sure you want to clear all shot markings from this session?")) return;
    setIsClearing(true);
    try {
      const res = await fetch(`http://localhost:8000/api/v1/sessions/${activeSession.id}/shots`, { method: "DELETE" });
      if (res.ok) {
        setShots([]);
        setCurrentFrameUrl(null);
        setDifferenceUrl(null);
        setStatistics({
          total_shots: 0,
          average_diameter_px: 0.0,
          largest_diameter_px: 0.0,
          smallest_diameter_px: 0.0,
          last_shot_time: null,
          session_status: activeSession.status,
          camera_status: "online"
        });
      }
    } catch (err) {
      console.error("Failed to clear shots:", err);
    } finally {
      setIsClearing(false);
    }
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  
  const [imgLoaded, setImgLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  
  const [dimensions, setDimensions] = useState({ width: 500, height: 500 });
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });

  // Use currentFrameUrl for overlay background if available, otherwise baselineUrl
  const activeImageUrl = currentFrameUrl || baselineUrl;

  // Resolve backend URL
  const resolveUrl = (url: string | null) => {
    if (!url) return null;
    return url.startsWith("http") ? url : `http://localhost:8000${url}`;
  };

  // Handle main overlay image loading
  useEffect(() => {
    if (!activeImageUrl) {
      setImgLoaded(false);
      imageRef.current = null;
      return;
    }

    const img = new Image();
    img.src = resolveUrl(activeImageUrl)!;
    img.onload = () => {
      imageRef.current = img;
      setImgLoaded(true);
      triggerResize();
    };
    img.onerror = () => {
      console.error("Failed to load target image from backend.");
      setImgLoaded(false);
    };
  }, [activeImageUrl]);

  const triggerResize = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const size = Math.max(300, Math.min(rect.width - 48, 550));
    setDimensions({ width: size, height: size });
  };

  useEffect(() => {
    triggerResize();
    window.addEventListener("resize", triggerResize);
    return () => window.removeEventListener("resize", triggerResize);
  }, [imgLoaded, viewMode]);

  // Main Canvas Render loop for Interactive Overlay
  const drawOverlayCanvas = (canvas: HTMLCanvasElement | null, isGridCell: boolean = false) => {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (imgLoaded && imageRef.current) {
      const img = imageRef.current;
      const imgRatio = img.naturalWidth / img.naturalHeight;
      let drawW = canvas.width;
      let drawH = canvas.height;
      let dx = 0;
      let dy = 0;

      if (imgRatio > 1) {
        drawH = canvas.width / imgRatio;
        dy = (canvas.height - drawH) / 2;
      } else {
        drawW = canvas.height * imgRatio;
        dx = (canvas.width - drawW) / 2;
      }

      ctx.drawImage(img, dx, dy, drawW, drawH);

      const currentScale = drawW / img.naturalWidth;
      if (!isGridCell) {
        scaleRef.current = currentScale;
        offsetRef.current = { x: dx, y: dy };
      }

      // Draw projected scoring zones (in 1000x1000 warped space, same transform as shots)
      if (showZones && projectedZones) {
        const warpScale = currentScale * (img.naturalWidth / (projectedZones.warped_size_px || 1000));
        const toCanvas = (p: number[]) => [p[0] * warpScale + dx, p[1] * warpScale + dy] as [number, number];

        ctx.lineWidth = isGridCell ? 0.8 : 1.2;
        ctx.font = isGridCell ? "bold 9px Inter, system-ui, sans-serif" : "bold 11px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        // Rectangular scoring regions
        projectedZones.scoring_regions.forEach((region) => {
          ctx.beginPath();
          region.polygon.forEach((pt, i) => {
            const [cx, cy] = toCanvas(pt);
            if (i === 0) ctx.moveTo(cx, cy);
            else ctx.lineTo(cx, cy);
          });
          ctx.closePath();
          ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
          ctx.stroke();
          const [lx, ly] = toCanvas(region.polygon[0]);
          ctx.fillStyle = "rgba(56, 189, 248, 0.9)";
          ctx.fillText(`${region.value}`, lx + 10, ly + 8);
        });

        // Concentric bullseye rings
        projectedZones.bullseyes.forEach((b) => {
          b.rings.forEach((ring) => {
            ctx.beginPath();
            ring.polygon.forEach((pt, i) => {
              const [cx, cy] = toCanvas(pt);
              if (i === 0) ctx.moveTo(cx, cy);
              else ctx.lineTo(cx, cy);
            });
            ctx.closePath();
            ctx.strokeStyle = ring.value === 10 ? "rgba(239, 68, 68, 0.65)" : "rgba(56, 189, 248, 0.45)";
            ctx.stroke();
          });
        });
      }

      shots.forEach((shot) => {
        if (!shot.is_valid) return;

        const canvasX = shot.x_raw * currentScale + dx;
        const canvasY = shot.y_raw * currentScale + dy;
        const radius = (shot.diameter_px * currentScale) / 2;

        const isSelected = !isGridCell && shot.id === selectedShotId;

        // Draw detailed contour if available
        if (shot.detection && shot.detection.raw_contour) {
          ctx.beginPath();
          shot.detection.raw_contour.forEach((pt, index) => {
            const px = pt[0] * currentScale + dx;
            const py = pt[1] * currentScale + dy;
            if (index === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.strokeStyle = isSelected ? "#ef4444" : "#10b981";
          ctx.lineWidth = isSelected ? 3 : 1.5;
          ctx.stroke();
          
          ctx.fillStyle = isSelected ? "rgba(239, 68, 68, 0.2)" : "rgba(16, 185, 129, 0.1)";
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(canvasX, canvasY, Math.max(radius, 4), 0, 2 * Math.PI);
          ctx.fillStyle = isSelected ? "rgba(239, 68, 68, 0.3)" : "rgba(16, 185, 129, 0.25)";
          ctx.fill();
          ctx.strokeStyle = isSelected ? "#ef4444" : "#10b981";
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          ctx.stroke();
        }

        if (isSelected) {
          ctx.beginPath();
          ctx.arc(canvasX, canvasY, Math.max(radius, 4) + 8, 0, 2 * Math.PI);
          ctx.strokeStyle = "rgba(239, 68, 68, 0.4)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Draw shot label
        ctx.fillStyle = "#ffffff";
        ctx.font = isGridCell ? "bold 10px Inter, system-ui, sans-serif" : "bold 12px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        
        ctx.beginPath();
        const labelOffset = isGridCell ? 6 : 10;
        const labelRadius = isGridCell ? 6 : 8;
        ctx.arc(canvasX, canvasY - Math.max(radius, 4) - labelOffset, labelRadius, 0, 2 * Math.PI);
        ctx.fillStyle = isSelected ? "#ef4444" : "#0f172a";
        ctx.fill();
        ctx.strokeStyle = isSelected ? "#ffffff" : "#10b981";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.fillText(shot.shot_number.toString(), canvasX, canvasY - Math.max(radius, 4) - labelOffset);

        // Score badge below the hole (decimal if available, else integer)
        if (shot.score !== null && shot.score !== undefined) {
          const scoreText = (shot.decimal_score !== null && shot.decimal_score !== undefined)
            ? shot.decimal_score.toFixed(1)
            : `${shot.score}`;
          ctx.font = isGridCell ? "bold 9px Inter, system-ui, sans-serif" : "bold 11px Inter, system-ui, sans-serif";
          ctx.fillStyle = "#38bdf8";
          ctx.fillText(scoreText, canvasX, canvasY + Math.max(radius, 4) + labelOffset);
        }
      });
    } else {
      // Draw Concentric Target Fallback graphic
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      if (!isGridCell) {
        scaleRef.current = 1;
        offsetRef.current = { x: 0, y: 0 };
      }

      ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(canvas.width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, canvas.height);
      ctx.stroke();

      const ringSpacing = canvas.width / 22;
      for (let r = 10; r >= 1; r--) {
        const radius = (11 - r) * ringSpacing;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
        if (r >= 9) {
          ctx.fillStyle = "#1e293b";
          ctx.fill();
        }
        ctx.strokeStyle = r === 10 ? "#ef4444" : "rgba(255, 255, 255, 0.15)";
        ctx.lineWidth = r === 10 ? 2 : 1;
        ctx.stroke();
      }
    }
  };

  useEffect(() => {
    if (viewMode === "overlay") {
      drawOverlayCanvas(canvasRef.current);
    } else if (viewMode === "grid") {
      drawOverlayCanvas(gridCanvasRef.current, true);
    }
  }, [imgLoaded, shots, selectedShotId, dimensions, viewMode, projectedZones, showZones]);

  // Handle interactive hover over overlay canvas
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || shots.length === 0 || viewMode !== "overlay") return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    let hoveredShotId: string | null = null;
    let minDistance = 20; // 20px hit range

    shots.forEach((shot) => {
      if (!shot.is_valid) return;
      const canvasX = shot.x_raw * scaleRef.current + offsetRef.current.x;
      const canvasY = shot.y_raw * scaleRef.current + offsetRef.current.y;
      
      const distance = Math.sqrt((mouseX - canvasX) ** 2 + (mouseY - canvasY) ** 2);
      if (distance < minDistance) {
        minDistance = distance;
        hoveredShotId = shot.id;
      }
    });

    if (hoveredShotId !== selectedShotId) {
      setSelectedShotId(hoveredShotId);
    }
  };

  const handleMouseLeave = () => {
    setSelectedShotId(null);
  };

  const TABS = [
    { mode: "overlay", label: "Overlay", icon: Layers },
    { mode: "calibration", label: "Calibration", icon: Scan },
    { mode: "baseline", label: "Homographed", icon: ImageIcon },
    { mode: "current", label: "Current", icon: Eye },
    { mode: "difference", label: "Difference", icon: Binary },
    { mode: "grid", label: "2x2 Compare", icon: LayoutGrid },
  ] as const;

  const calibrationUrl = activeSession
    ? `http://localhost:8000/static/uploads/debug_calibration_${activeSession.id}.jpg?t=${calibTs}`
    : null;

  return (
    <div ref={containerRef} className="glass-panel p-6 flex flex-col items-center justify-between h-full space-y-4">
      
      {/* Header controls */}
      <div className="flex flex-col sm:flex-row justify-between items-center w-full gap-4 pb-2 border-b border-white/5">
        <div className="flex items-center gap-2">
          <Crosshair className="w-5 h-5 text-neon" />
          <h3 className="text-sm font-bold font-mono tracking-wider uppercase">Image Review Station</h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowZones(!showZones)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition text-xs font-mono ${
              showZones
                ? "bg-sky-950/40 border-sky-500/30 text-sky-300"
                : "bg-white/5 border-white/5 text-gray-500 hover:text-white"
            }`}
            title="Toggle scoring zone overlay"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ZONES</span>
          </button>
          {activeSession && shots.length > 0 && (
            <button
              onClick={handleClearShots}
              disabled={isClearing}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-950/40 border border-red-500/20 hover:bg-red-900/40 transition text-red-400 hover:text-red-300 text-xs font-mono"
              title="Clear all shot markings"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">CLEAR MARKS</span>
            </button>
          )}
          <button onClick={triggerResize} className="p-1.5 rounded bg-white/5 border border-white/5 hover:bg-white/10 transition text-gray-400 hover:text-white" title="Recenter View">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs Selector */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#030712] p-1 border border-white/5 rounded-lg w-full">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = viewMode === tab.mode;
          return (
            <button
              key={tab.mode}
              onClick={() => setViewMode(tab.mode)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] sm:text-xs font-mono font-bold transition-all duration-150 ${
                isActive 
                  ? "bg-neon text-[#030712] shadow-lg shadow-neon/15"
                  : "text-gray-400 hover:text-white hover:bg-white/5"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label.toUpperCase()}</span>
            </button>
          );
        })}
      </div>

      {/* Main visual panel wrapper */}
      <div className="relative border border-white/5 bg-[#030712] rounded-lg overflow-hidden flex items-center justify-center p-2 w-full min-h-[350px] sm:min-h-[500px]">
        
        {/* VIEW: 2x2 Grid Compare Mode */}
        {viewMode === "grid" && (
          <div className="grid grid-cols-2 gap-2 w-full h-full max-w-[550px] aspect-square">
            
            {/* Grid Box 1: Baseline */}
            <div className="relative border border-white/5 bg-black rounded-lg overflow-hidden aspect-square flex items-center justify-center group">
              {baselineUrl ? (
                <img
                  src={resolveUrl(baselineUrl)!}
                  alt="Baseline Target"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center p-2">
                  <ImageIcon className="w-6 h-6 text-gray-600 mb-1" />
                  <span className="text-[11px] font-mono text-gray-500">AWAITING BASELINE</span>
                </div>
              )}
              <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 border border-white/10 rounded text-[10px] font-mono text-gray-400 group-hover:text-white transition">
                1. BASELINE REFERENCE
              </div>
            </div>

            {/* Grid Box 2: Current */}
            <div className="relative border border-white/5 bg-black rounded-lg overflow-hidden aspect-square flex items-center justify-center group">
              {currentFrameUrl ? (
                <img
                  src={resolveUrl(currentFrameUrl)!}
                  alt="Current Post-Fire"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center p-2">
                  <Eye className="w-6 h-6 text-gray-600 mb-1" />
                  <span className="text-[11px] font-mono text-gray-500">AWAITING POST-FIRE</span>
                </div>
              )}
              <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 border border-white/10 rounded text-[10px] font-mono text-gray-400 group-hover:text-white transition">
                2. CURRENT (POST-FIRE)
              </div>
            </div>

            {/* Grid Box 3: Difference */}
            <div className="relative border border-white/5 bg-black rounded-lg overflow-hidden aspect-square flex items-center justify-center group">
              {differenceUrl ? (
                <img
                  src={resolveUrl(differenceUrl)!}
                  alt="CV Difference Map"
                  className="w-full h-full object-contain invert brightness-125"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center p-2">
                  <Binary className="w-6 h-6 text-gray-600 mb-1" />
                  <span className="text-[11px] font-mono text-gray-500">AWAITING DIFFERENCE</span>
                </div>
              )}
              <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 border border-white/10 rounded text-[10px] font-mono text-gray-400 group-hover:text-white transition">
                3. CV DIFFERENCE MAP
              </div>
            </div>

            {/* Grid Box 4: Interactive Overlay */}
            <div className="relative border border-white/5 bg-black rounded-lg overflow-hidden aspect-square flex items-center justify-center group">
              <canvas
                ref={gridCanvasRef}
                width={dimensions.width / 2}
                height={dimensions.height / 2}
                className="max-w-full max-h-full object-contain"
              />
              <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 border border-white/10 rounded text-[10px] font-mono text-gray-400 group-hover:text-white transition">
                4. DETECTION OVERLAY
              </div>
            </div>

          </div>
        )}

        {/* VIEW: Single Tab Modes */}
        {viewMode === "overlay" && (
          <canvas
            ref={canvasRef}
            width={dimensions.width}
            height={dimensions.height}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className="cursor-crosshair max-w-full"
          />
        )}

        {viewMode === "calibration" && (
          <div className="flex items-center justify-center w-full h-full max-w-[550px] aspect-square">
            {calibrationUrl && !calibError ? (
              <img
                src={calibrationUrl}
                alt="Calibration / Homography View"
                className="max-w-full max-h-[500px] object-contain rounded-lg shadow-2xl border border-white/10"
                onError={() => setCalibError(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center p-6">
                <Scan className="w-12 h-12 text-gray-600 mb-3" />
                <span className="text-xs font-mono text-gray-500">
                  No calibration view yet. Capture "BEFORE FIRE", then use "ALIGN ZONES TO REAL TARGET" to fit the scoring zones to the print.
                </span>
              </div>
            )}
          </div>
        )}

        {viewMode === "baseline" && (
          <div className="flex items-center justify-center w-full h-full max-w-[550px] aspect-square">
            {baselineUrl ? (
              <img
                src={resolveUrl(baselineUrl)!}
                alt="Homographed (perspective-rectified) baseline"
                className="max-w-full max-h-[500px] object-contain rounded-lg shadow-2xl border border-white/10"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center p-6">
                <ImageIcon className="w-12 h-12 text-gray-600 mb-3" />
                <span className="text-xs font-mono text-gray-500">No baseline image captured. Click "BEFORE FIRE" to capture.</span>
              </div>
            )}
          </div>
        )}

        {viewMode === "current" && (
          <div className="flex items-center justify-center w-full h-full max-w-[550px] aspect-square">
            {currentFrameUrl ? (
              <img
                src={resolveUrl(currentFrameUrl)!}
                alt="Current Post-Fire"
                className="max-w-full max-h-[500px] object-contain rounded-lg shadow-2xl border border-white/10"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center p-6">
                <Eye className="w-12 h-12 text-gray-600 mb-3" />
                <span className="text-xs font-mono text-gray-500">No post-fire image captured. Click "AFTER FIRE" to capture.</span>
              </div>
            )}
          </div>
        )}

        {viewMode === "difference" && (
          <div className="flex items-center justify-center w-full h-full max-w-[550px] aspect-square">
            {differenceUrl ? (
              <img
                src={resolveUrl(differenceUrl)!}
                alt="Binarized Difference Image"
                className="max-w-full max-h-[500px] object-contain rounded-lg shadow-2xl border border-white/10 invert brightness-125"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center p-6">
                <Binary className="w-12 h-12 text-gray-600 mb-3" />
                <span className="text-xs font-mono text-gray-500">No difference map available. Capture "AFTER FIRE" to run difference detection.</span>
              </div>
            )}
          </div>
        )}

        {/* Global Warnings / State alerts */}
        {!baselineUrl && viewMode === "overlay" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm p-6 text-center">
            <ShieldAlert className="w-10 h-10 text-amber-500 mb-3" />
            <h4 className="font-mono text-sm font-semibold text-white uppercase tracking-wider">Baseline Required</h4>
            <p className="text-xs text-gray-400 mt-1 max-w-[280px]">
              Capture a baseline "Before Fire" target image first to calibrate the camera and differencing engine.
            </p>
          </div>
        )}
      </div>

      {/* Footer dimension details */}
      <div className="w-full flex justify-between items-center text-[12px] text-gray-500 font-mono pt-2 border-t border-white/5">
        <span>RESOLUTION: {imageRef.current ? `${imageRef.current.naturalWidth}x${imageRef.current.naturalHeight}px` : "N/A"}</span>
        <span>VIEW MODE: {viewMode.toUpperCase()}</span>
      </div>
    </div>
  );
}
