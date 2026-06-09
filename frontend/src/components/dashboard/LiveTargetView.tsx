"use client";

import React, { useRef, useEffect, useState } from "react";
import { useStore, Shot } from "@/store/useStore";
import { Maximize2, ShieldAlert, Crosshair, Trash2 } from "lucide-react";

export default function LiveTargetView() {
  const { shots, selectedShotId, setSelectedShotId, baselineUrl, currentFrameUrl, activeSession, setShots, setStatistics, setCurrentFrameUrl } = useStore();
  const [isClearing, setIsClearing] = useState(false);

  const handleClearShots = async () => {
    if (!activeSession) return;
    if (!confirm("Are you sure you want to clear all shot markings from this session?")) return;
    setIsClearing(true);
    try {
      const res = await fetch(`http://localhost:8000/api/v1/sessions/${activeSession.id}/shots`, { method: "DELETE" });
      if (res.ok) {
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
      }
    } catch (err) {
      console.error("Failed to clear shots:", err);
    } finally {
      setIsClearing(false);
    }
  };
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [dimensions, setDimensions] = useState({ width: 600, height: 600 });
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });

  // Use currentFrameUrl if available, otherwise fall back to baselineUrl
  const activeImageUrl = currentFrameUrl || baselineUrl;

  // Handle image loading
  useEffect(() => {
    if (!activeImageUrl) {
      setImgLoaded(false);
      imageRef.current = null;
      return;
    }

    const img = new Image();
    // Resolve absolute path or standard local URL proxying
    img.src = activeImageUrl.startsWith("http") ? activeImageUrl : `http://localhost:8000${activeImageUrl}`;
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

  // Handle responsive resizing
  const triggerResize = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const size = Math.max(350, Math.min(rect.width - 32, 600));
    setDimensions({ width: size, height: size });
  };

  useEffect(() => {
    triggerResize();
    window.addEventListener("resize", triggerResize);
    return () => window.removeEventListener("resize", triggerResize);
  }, [imgLoaded]);

  // Main Canvas Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (imgLoaded && imageRef.current) {
      const img = imageRef.current;
      // Calculate scaling to maintain aspect ratio inside square canvas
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

      // Draw background image
      ctx.drawImage(img, dx, dy, drawW, drawH);

      // Save scaling factor & offset details for coordinates mapping
      const currentScale = drawW / img.naturalWidth;
      scaleRef.current = currentScale;
      offsetRef.current = { x: dx, y: dy };

      // Draw shots
      shots.forEach((shot) => {
        if (!shot.is_valid) return;

        const canvasX = shot.x_raw * currentScale + dx;
        const canvasY = shot.y_raw * currentScale + dy;
        const radius = (shot.diameter_px * currentScale) / 2;

        const isSelected = shot.id === selectedShotId;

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
          
          // Fill contour with transparent color
          ctx.fillStyle = isSelected ? "rgba(239, 68, 68, 0.2)" : "rgba(16, 185, 129, 0.1)";
          ctx.fill();
        } else {
          // Fallback to bounding circle
          ctx.beginPath();
          ctx.arc(canvasX, canvasY, Math.max(radius, 4), 0, 2 * Math.PI);
          ctx.fillStyle = isSelected ? "rgba(239, 68, 68, 0.3)" : "rgba(16, 185, 129, 0.25)";
          ctx.fill();
          ctx.strokeStyle = isSelected ? "#ef4444" : "#10b981";
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          ctx.stroke();
        }

        // Selected pulsating effect
        if (isSelected) {
          ctx.beginPath();
          ctx.arc(canvasX, canvasY, Math.max(radius, 4) + 8, 0, 2 * Math.PI);
          ctx.strokeStyle = "rgba(239, 68, 68, 0.4)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Draw shot label
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 10px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        
        // Draw label background circle
        ctx.beginPath();
        ctx.arc(canvasX, canvasY - Math.max(radius, 4) - 10, 8, 0, 2 * Math.PI);
        ctx.fillStyle = isSelected ? "#ef4444" : "#0f172a";
        ctx.fill();
        ctx.strokeStyle = isSelected ? "#ffffff" : "#10b981";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.fillText(shot.shot_number.toString(), canvasX, canvasY - Math.max(radius, 4) - 10);
      });
    } else {
      // Draw Concentric Target Fallback graphic
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      scaleRef.current = 1;
      offsetRef.current = { x: 0, y: 0 };

      // Draw crosshair backdrop lines
      ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(canvas.width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, canvas.height);
      ctx.stroke();

      // Rings (10 to 1)
      const ringSpacing = canvas.width / 22;
      for (let r = 10; r >= 1; r--) {
        const radius = (11 - r) * ringSpacing;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
        
        if (r >= 9) {
          // Center target rings
          ctx.fillStyle = "#1e293b";
          ctx.fill();
        }
        
        ctx.strokeStyle = r === 10 ? "#ef4444" : "rgba(255, 255, 255, 0.15)";
        ctx.lineWidth = r === 10 ? 2 : 1;
        ctx.stroke();

        // Ring scores
        ctx.fillStyle = r >= 9 ? "rgba(255, 255, 255, 0.4)" : "rgba(255, 255, 255, 0.25)";
        ctx.font = "9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(r.toString(), cx, cy - radius + 8);
        ctx.fillText(r.toString(), cx, cy + radius - 8);
      }
    }
  }, [imgLoaded, shots, selectedShotId, dimensions]);

  // Handle hover detection
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || shots.length === 0) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    
    // Relative click on coordinates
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

  return (
    <div ref={containerRef} className="glass-panel p-6 flex flex-col items-center justify-between h-full">
      <div className="flex justify-between items-center w-full mb-4">
        <div className="flex items-center gap-2">
          <Crosshair className="w-5 h-5 text-neon" />
          <h3 className="text-base font-bold font-mono tracking-wider uppercase">Live Target Visualizer</h3>
        </div>
        <div className="flex gap-2">
          {activeSession && shots.length > 0 && (
            <button
              onClick={handleClearShots}
              disabled={isClearing}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-950/40 border border-red-500/20 hover:bg-red-900/40 transition text-red-400 hover:text-red-300 text-xs font-mono"
              title="Clear all shot markings"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>CLEAR MARKS</span>
            </button>
          )}
          <button onClick={triggerResize} className="p-1.5 rounded bg-white/5 border border-white/5 hover:bg-white/10 transition text-gray-400 hover:text-white" title="Recenter View">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative border border-white/5 bg-[#030712] rounded-lg overflow-hidden flex items-center justify-center p-2">
        <canvas
          ref={canvasRef}
          width={dimensions.width}
          height={dimensions.height}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          className="cursor-crosshair max-w-full"
        />

        {!baselineUrl && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm p-6 text-center">
            <ShieldAlert className="w-10 h-10 text-amber-500 mb-3" />
            <h4 className="font-mono text-sm font-semibold text-white uppercase tracking-wider">Baseline Required</h4>
            <p className="text-xs text-gray-400 mt-1 max-w-[280px]">
              Upload a baseline camera frame image first to calibrate the camera differencing engine.
            </p>
          </div>
        )}
      </div>

      <div className="w-full flex justify-between items-center text-[10px] text-gray-500 font-mono mt-4">
        <span>RESOLUTION: {imageRef.current ? `${imageRef.current.naturalWidth}x${imageRef.current.naturalHeight}px` : "N/A"}</span>
        <span>SCALE: {imageRef.current ? `${(scaleRef.current * 100).toFixed(1)}%` : "1:1"}</span>
      </div>
    </div>
  );
}
