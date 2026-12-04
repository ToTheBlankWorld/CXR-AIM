"use client";

import React from "react";
import { Play, AlertTriangle, Terminal, ChevronDown, ChevronUp, Clock, Shield, Camera } from "lucide-react";
import LiveTargetView from "./LiveTargetView";
import MobileActionButtons from "./MobileActionButtons";
import CameraMappingList from "./CameraMappingList";
import { useStore } from "@/store/useStore";
import { BACKEND_URL } from "@/config";

interface TechnicianDashboardProps {
  userRole: string;
  activeSession: any;
  isCameraActive: boolean;
  isCapturingBeforeFire: boolean;
  baselineUrl: string | null;
  isDetecting: boolean;
  cameraOnline: boolean;
  pingCooldown: number;
  handlePingCamera: () => Promise<void>;
  cameraSource: string;
  setCameraSource: (val: string) => void;
  cameraResolution: string;
  setCameraResolution: (val: string) => void;
  toggleCamera: () => Promise<void> | void;
  zoomFactor: number;
  handleZoomChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isCalibrating: boolean;
  handleCalibrate: (contourOnly: boolean) => void;
  handleBeforeFire: () => void;
  handleFire: () => void;
  handleBaselineUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDetectUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  sessionDetailsTab: string;
  setSessionDetailsTab: (tab: "shots" | "candidates" | "stats") => void;
  logs: string[];
  handleCloseSession: () => Promise<void> | void;
  cameraMappings?: { [lane: number]: string };
  selectedLane?: number;
  onSelectLane?: (lane: number) => void;
  onTestConnection?: (source: string) => void;
  onSaveCameraMapping?: (laneId: number, source: string) => void;
  isTestingConnection?: boolean;
  isSavingMapping?: boolean;
  /** True when the camera-mappings request failed (honest list state). */
  cameraMappingsError?: boolean;
}

export default function TechnicianDashboard({
  userRole,
  activeSession,
  isCameraActive,
  isCapturingBeforeFire,
  baselineUrl,
  isDetecting,
  cameraOnline,
  pingCooldown,
  handlePingCamera,
  cameraSource,
  setCameraSource,
  cameraResolution,
  setCameraResolution,
  toggleCamera,
  zoomFactor,
  handleZoomChange,
  isCalibrating,
  handleCalibrate,
  handleBeforeFire,
  handleFire,
  handleBaselineUpload,
  handleDetectUpload,
  sessionDetailsTab,
  setSessionDetailsTab,
  logs,
  handleCloseSession,
  cameraMappings = {},
  selectedLane = 1,
  onSelectLane,
  onTestConnection,
  onSaveCameraMapping,
  isTestingConnection = false,
  isSavingMapping = false,
  cameraMappingsError = false,
}: TechnicianDashboardProps) {
  const [showMeta, setShowMeta] = React.useState(true);
  const statistics = useStore((state) => state.statistics);

  // Helper for weapon type display
  const getWeaponType = (caliber: number | undefined | null): string => {
    if (!caliber) return "N/A";
    if (caliber === 5.56) return "Rifle (5.56mm)";
    if (caliber === 7.62) return "Rifle (7.62mm)";
    if (caliber === 9) return "Pistol (9mm)";
    return `${caliber}mm`;
  };
  return (
    <>
      {/* ========================================== */}
      {/* DESKTOP LAYOUT (xl and above)              */}
      {/* ========================================== */}
      <div className="hidden xl:grid xl:grid-cols-12 xl:col-span-12 gap-6 items-stretch w-full">
        {/* Left Column: Visualizer & Calibration Control (col-span-7 - 58% width dominant anchor) */}
        <div className="xl:col-span-7 flex flex-col gap-6 xl:sticky xl:top-[24px] xl:max-h-[calc(100vh-80px)] xl:overflow-y-auto pr-1 scrollbar-thin">
          <div className="xl:order-2">
            <LiveTargetView
              cameraOnline={cameraOnline}
              isCameraActive={isCameraActive}
              pingCooldown={pingCooldown}
              handlePingCamera={handlePingCamera}
            />
          </div>

          {/* Session Controller Panel (Camera Streaming & Calibration) */}
          <div id="technician-camera-panel-desktop" className="glass-panel p-6 xl:order-1">
            <div className="flex justify-between items-center w-full mb-4 border-b border-border-custom pb-3">
              <div className="flex items-center gap-2">
                <Play className="w-5 h-5 text-neon" />
                <h3 className="text-sm font-bold tracking-wider uppercase text-text-primary">Live Camera Integration</h3>
              </div>
              
              {/* Ping Camera Status Button */}
              <div className="flex items-center gap-2.5">
                <span className={`w-2 h-2 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
                <span className="text-[11px] font-mono uppercase text-text-secondary">
                  {cameraOnline || isCameraActive ? "Online" : "Offline"}
                </span>
                <button
                  onClick={handlePingCamera}
                  disabled={pingCooldown > 0}
                  className="px-2.5 py-1 bg-surface-secondary hover:bg-hover-val text-text-secondary disabled:text-text-disabled disabled:hover:bg-surface-secondary border border-border-custom rounded text-[11px] font-mono transition"
                >
                  {pingCooldown > 0 ? `PING (${pingCooldown}s)` : "PING CAMERA"}
                </button>
              </div>
            </div>

            {/* Stage 4-A (A5): stored lane→source mappings, configuration only — no fabricated per-camera status. */}
            <CameraMappingList mappings={cameraMappings} error={cameraMappingsError} />

            {!activeSession ? (
              <div className="flex items-center gap-3 p-4 border border-border-custom bg-surface-secondary rounded-lg text-xs font-mono text-amber-500">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <span>No active shooting session. Click "NEW SESSION" above to begin.</span>
              </div>
            ) : (
              <div className="space-y-4">
                
                {/* Lane & Camera Source Selector */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                    <div className="space-y-1">
                      <label className="text-[11px] font-mono uppercase text-text-secondary">Select Firing Lane</label>
                      <select
                        value={selectedLane}
                        onChange={(e) => onSelectLane?.(parseInt(e.target.value))}
                        disabled={isCameraActive}
                        className="w-full h-9 bg-surface-secondary border border-border-custom rounded px-2.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary transition disabled:opacity-50"
                      >
                        {Array.from({ length: 20 }, (_, i) => i + 1).map((laneNum) => (
                          <option key={laneNum} value={laneNum}>
                            Lane {laneNum.toString().padStart(2, "0")}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-1 md:col-span-2 space-y-1">
                      <label className="text-[11px] font-mono uppercase text-text-secondary">Camera Source (IP or Index)</label>
                      <input
                        type="text"
                        placeholder="e.g. 192.168.1.101 or 0"
                        value={cameraSource}
                        onChange={(e) => setCameraSource(e.target.value)}
                        disabled={isCameraActive}
                        className="w-full h-9 bg-surface-secondary border border-border-custom rounded px-2.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary transition disabled:opacity-50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-mono uppercase text-text-secondary">Resolution</label>
                      <select
                        value={cameraResolution}
                        onChange={(e) => setCameraResolution(e.target.value)}
                        disabled={isCameraActive}
                        className="w-full h-9 bg-surface-secondary border border-border-custom rounded px-2 text-xs font-mono text-text-primary focus:outline-none focus:border-primary transition disabled:opacity-50"
                      >
                        <option value="native">Native (Highest)</option>
                        <option value="3840x2160">3840x2160 (4K UHD)</option>
                        <option value="1920x1080">1920x1080 (1080p FHD)</option>
                        <option value="1280x720">1280x720 (720p HD)</option>
                        <option value="640x480">640x480 (VGA)</option>
                      </select>
                    </div>
                  </div>

                  {/* Mapping Actions & Connect controls */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/5">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onTestConnection?.(cameraSource)}
                        disabled={isCameraActive || isTestingConnection || !cameraSource}
                        className="h-9 px-3 bg-indigo-950/20 hover:bg-indigo-950/40 text-indigo-400 border border-indigo-500/20 hover:border-indigo-500/40 disabled:opacity-50 text-xs font-mono font-bold rounded transition active:scale-95 cursor-pointer flex items-center justify-center"
                      >
                        {isTestingConnection ? "TESTING..." : "TEST CONNECTION"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveCameraMapping?.(selectedLane, cameraSource)}
                        disabled={isCameraActive || isSavingMapping || !cameraSource}
                        className="h-9 px-3 bg-emerald-950/20 hover:bg-emerald-950/40 text-emerald-400 border border-emerald-500/20 border-emerald-500/40 disabled:opacity-50 text-xs font-mono font-bold rounded transition active:scale-95 cursor-pointer flex items-center justify-center"
                      >
                        {isSavingMapping ? "SAVING..." : "SAVE MAPPING"}
                      </button>
                    </div>

                    <button
                      onClick={toggleCamera}
                      className={`h-9 px-5 rounded text-xs font-mono font-bold transition-all duration-150 active:scale-95 flex items-center justify-center ${
                        isCameraActive
                          ? "bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                          : "bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                      }`}
                    >
                      {isCameraActive ? "DISCONNECT CAMERA" : "CONNECT CAMERA"}
                    </button>
                  </div>
                </div>

                {/* Video Preview Feed & Zoom Slider */}
                {isCameraActive && (
                  <div className="space-y-3">
                    <div className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                      <img
                        src={`${BACKEND_URL}/api/v1/camera/stream`}
                        alt="Camera Video Stream Feed"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 rounded text-[11px] font-mono text-neon border border-neon/20 animate-pulse">
                        LIVE FEED
                      </div>
                    </div>

                    {/* Digital Zoom Slider */}
                    <div className="space-y-1.5 p-3 bg-white/2 border border-white/5 rounded-lg">
                      <div className="flex justify-between text-[11px] font-mono text-gray-400">
                        <span>DIGITAL FEED ZOOM:</span>
                        <span className="text-neon font-bold">{zoomFactor.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="1.0"
                        max="3.0"
                        step="0.1"
                        value={zoomFactor}
                        onChange={handleZoomChange}
                        className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon focus:outline-none"
                        style={{
                          accentColor: "var(--success)"
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Calibration Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  
                  {/* Calibrate target on wall */}
                  <button
                    onClick={() => handleCalibrate(false)}
                    disabled={!isCameraActive || isCalibrating}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 shadow-lg ${
                      !isCameraActive
                        ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
                        : "border-primary/30 bg-primary/10 text-text-primary hover:bg-primary/15"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 ${!isCameraActive ? "text-primary/60" : "text-primary"}`}>
                        1. Calibrate Target
                      </h4>
                      <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                        Place target sheet on the wall, then auto-detect corners and lock perspective homography mapping.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded mt-2 border ${
                      !isCameraActive 
                        ? "bg-surface border-border-custom text-text-disabled" 
                        : "bg-primary/10 border-primary/20 text-primary"
                    }`}>
                      {isCalibrating ? "ANALYZING..." : "CALIBRATE"}
                    </span>
                  </button>

                  {/* Calibrate target on wall - Contour Only */}
                  <button
                    onClick={() => handleCalibrate(true)}
                    disabled={!isCameraActive || isCalibrating}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 shadow-lg ${
                      !isCameraActive
                        ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
                        : "border-warning-val/30 bg-warning-val/10 text-text-primary hover:bg-warning-val/15"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 ${!isCameraActive ? "text-warning-val/60" : "text-warning-val"}`}>
                        1b. Contour Calibrate
                      </h4>
                      <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                        Bypass AprilTag detection. Direct detection of target paper outer boundaries using contours.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded mt-2 border animate-pulse ${
                      !isCameraActive
                        ? "bg-surface border-border-custom text-text-disabled"
                        : "bg-warning-val/10 border-warning-val/20 text-warning-val"
                    }`}>
                      {isCalibrating ? "ANALYZING..." : "CONTOUR CALIBRATE"}
                    </span>
                  </button>
                </div>

                {/* Technician Workflow Section */}
                <div className="border-t border-border-custom/50 pt-4 mt-4">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-text-primary mb-3 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-neon animate-pulse" />
                    Technician Workflow
                  </h4>
                  <div className="grid grid-cols-2 gap-4 w-full animate-fade-in">
                    {/* Before Fire Action Card */}
                    <button
                      onClick={handleBeforeFire}
                      disabled={!isCameraActive || isCapturingBeforeFire}
                      className={`flex flex-col justify-between items-start text-left p-5 rounded-xl border transition min-h-[10.5rem] shadow-lg focus:outline-none focus:ring-2 focus:ring-info-val/50 group relative overflow-hidden ${
                        !isCameraActive
                          ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-60"
                          : isCapturingBeforeFire
                          ? "border-info-val/50 bg-info-val/10 text-info-val"
                          : "border-info-val/30 bg-info-val/5 text-text-primary hover:bg-info-val/10 hover:border-info-val/50"
                      }`}
                    >
                      <div className="space-y-2 z-10">
                        <div className="flex items-center gap-2">
                          <Camera className={`w-5 h-5 ${!isCameraActive ? "text-text-disabled" : "text-info-val group-hover:scale-110 transition-transform"}`} />
                          <h4 className="text-sm font-bold uppercase tracking-wider">📷 Before Fire</h4>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                          Capture the baseline image before firing. Creates the reference image for all future impact detection.
                        </p>
                      </div>
                      <span className={`text-[11px] font-mono font-bold px-3 py-1.5 rounded-lg border mt-3 transition z-10 ${
                        !isCameraActive 
                          ? "bg-surface border-border-custom text-text-disabled" 
                          : isCapturingBeforeFire
                          ? "bg-info-val/20 border-info-val/40 text-info-val animate-pulse"
                          : "bg-info-val/10 border-info-val/20 text-info-val"
                      }`}>
                        {isCapturingBeforeFire ? "CAPTURING..." : "BEFORE FIRE"}
                      </span>
                      {isCameraActive && !isCapturingBeforeFire && (
                        <div className="absolute inset-0 bg-gradient-to-tr from-info-val/0 via-info-val/0 to-info-val/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                      )}
                    </button>

                    {/* Trigger Fired Action Card */}
                    <button
                      onClick={handleFire}
                      disabled={!isCameraActive || !baselineUrl || isDetecting}
                      className={`flex flex-col justify-between items-start text-left p-5 rounded-xl border transition min-h-[10.5rem] shadow-lg focus:outline-none focus:ring-2 focus:ring-error-val/50 group relative overflow-hidden ${
                        !isCameraActive || !baselineUrl
                          ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-60"
                          : isDetecting
                          ? "border-error-val/50 bg-error-val/10 text-error-val"
                          : "border-error-val/30 bg-error-val/5 text-text-primary hover:bg-error-val/10 hover:border-error-val/50"
                      }`}
                    >
                      <div className="space-y-2 z-10">
                        <div className="flex items-center gap-2">
                          <Play className={`w-5 h-5 ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-error-val group-hover:scale-110 transition-transform"}`} />
                          <h4 className="text-sm font-bold uppercase tracking-wider">🔥 Trigger Fired</h4>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-text-secondary"}`}>
                          Capture the post-shot frame. Runs impact localization using the stored baseline.
                        </p>
                      </div>
                      <span className={`text-[11px] font-mono font-bold px-3 py-1.5 rounded-lg border mt-3 transition z-10 ${
                        !isCameraActive || !baselineUrl
                          ? "bg-surface border-border-custom text-text-disabled" 
                          : isDetecting
                          ? "bg-error-val/20 border-error-val/40 text-error-val animate-pulse"
                          : "bg-error-val/10 border-error-val/20 text-error-val"
                      }`}>
                        {isDetecting ? "ANALYZING IMPACT..." : "TRIGGER FIRED"}
                      </span>
                      {isCameraActive && baselineUrl && !isDetecting && (
                        <div className="absolute inset-0 bg-gradient-to-tr from-error-val/0 via-error-val/0 to-error-val/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Manual file upload fallback */}
                <div className="border-t border-white/5 pt-3 mt-3 flex flex-wrap justify-between items-center gap-2 text-[11px] font-mono text-gray-500 font-mono">
                  <span className="whitespace-nowrap">MANUAL FILE UPLOADS:</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="text-neon hover:underline cursor-pointer whitespace-nowrap">
                      UPLOAD BASE
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleBaselineUpload}
                        className="hidden"
                      />
                    </label>
                    <span>|</span>
                    <label className={`text-neon hover:underline cursor-pointer whitespace-nowrap ${!baselineUrl ? "pointer-events-none opacity-40" : ""}`}>
                      ANALYZE FILE
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleDetectUpload}
                        className="hidden"
                        disabled={!baselineUrl}
                      />
                    </label>
                  </div>
                </div>

              </div>
            )}
          </div>
        </div>

        {/* Right Column: Overview, Status Row & Telemetry Logs (col-span-5 - 42% width) */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          {/* Collapsible Session & Shooter Metadata Profile */}
          <div className="w-full">
            <div
              className="w-full flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between bg-surface border border-border-custom rounded-xl p-2.5 md:p-3 font-mono text-[11px] md:text-xs text-text-secondary hover:text-text-primary uppercase tracking-wider transition focus:outline-none"
            >
              <button
                onClick={() => setShowMeta(!showMeta)}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left cursor-pointer"
              >
                <span className={`w-2 h-2 rounded-full bg-neon ${showMeta ? "animate-pulse" : ""} neon-glow`} />
                <span className="font-bold text-text-primary">Session & Shooter Profile</span>
                <span className="text-[11px] text-text-disabled lowercase normal-case text-indigo-400 font-bold">
                  (All Shooters)
                </span>
              </button>
              <div className="flex items-center gap-2 md:gap-3 self-end sm:self-auto">
                <button
                  onClick={() => setShowMeta(!showMeta)}
                  className="flex items-center gap-1 text-text-disabled hover:text-text-primary uppercase text-[11px] cursor-pointer"
                >
                  <span>{showMeta ? "Collapse" : "Expand"}</span>
                  {showMeta ? <ChevronUp className="w-4 h-4 text-neon" /> : <ChevronDown className="w-4 h-4 text-neon" />}
                </button>
              </div>
            </div>

            {showMeta && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3 bg-surface-secondary border border-border-custom rounded-xl p-3 font-mono text-[11px] md:text-[11px] w-full shadow-lg animate-fade-in mt-2">
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Shooter Name</span>
                  <span className="text-text-primary font-semibold text-[11px] md:text-xs truncate" title="All Shooters">
                    All Shooters
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Shooter ID</span>
                  <span className="text-indigo-400 font-semibold text-[11px] md:text-xs truncate" title="N/A">
                    N/A
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Unit</span>
                  <span className="text-emerald-400 font-semibold text-[11px] md:text-xs truncate" title={activeSession?.unit_number || "N/A"}>
                    {activeSession?.unit_number || "N/A"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Drill Type</span>
                  <span className="text-amber-400 font-semibold text-[11px] md:text-xs uppercase truncate" title={activeSession?.drill_type || "N/A"}>
                    {activeSession?.drill_type || "N/A"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Range</span>
                  <span className="text-sky-400 font-semibold text-[11px] md:text-xs truncate" title={activeSession?.session_range || "N/A"}>
                    {activeSession?.session_range || "N/A"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Weapon Type</span>
                  <span className="text-rose-400 font-semibold text-[11px] md:text-xs truncate" title={getWeaponType(activeSession?.bullet_caliber)}>
                    {getWeaponType(activeSession?.bullet_caliber)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Compact Status Row */}
          <div className="grid grid-cols-3 gap-4 w-full animate-fade-in">
            {/* Last Detection Time */}
            <div className="glass-panel p-3 flex items-center justify-between border border-info-val/10 bg-info-val/5 shadow-md rounded-xl">
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Last Detection</span>
                <span className="text-xs font-bold text-text-primary font-mono mt-0.5 truncate">
                  {(() => {
                    const timeStr = statistics?.last_shot_time;
                    if (!timeStr) return "N/A";
                    const date = new Date(timeStr);
                    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                  })()}
                </span>
              </div>
              <Clock className="w-4 h-4 text-info-val shrink-0 ml-2" />
            </div>

            {/* Current Session */}
            <div className="glass-panel p-3 flex items-center justify-between border border-warning-val/10 bg-warning-val/5 shadow-md rounded-xl">
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Current Session</span>
                <span className="text-xs font-bold text-text-primary font-mono mt-0.5 truncate" title={activeSession ? activeSession.name : "None Active"}>
                  {activeSession ? activeSession.name : "None Active"}
                </span>
              </div>
              <Shield className="w-4 h-4 text-warning-val shrink-0 ml-2" />
            </div>

            {/* Optical Sensor */}
            <div className="glass-panel p-3 flex items-center justify-between border border-success-val/10 bg-success-val/5 shadow-md rounded-xl">
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Optical Sensor</span>
                <span className="text-xs font-bold text-text-primary font-mono mt-0.5 truncate">
                  {(statistics?.camera_status || "offline").toUpperCase()}
                </span>
              </div>
              <Camera className={`w-4 h-4 shrink-0 ml-2 ${statistics?.camera_status === "online" ? "text-success-val animate-pulse" : "text-error-val"}`} />
            </div>
          </div>

          {/* Telemetry Log Console */}
          <div className="glass-panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-white/5 pb-2">
              <div className="flex items-center gap-2 text-gray-400">
                <Terminal className="w-4 h-4 text-neon" />
                <span className="text-xs font-mono tracking-wider uppercase font-bold text-white">System Console Log</span>
              </div>
              <span className="text-[11px] font-mono text-gray-500 uppercase whitespace-nowrap">SYS_LOGS // STDOUT</span>
            </div>
            
            <div className="h-24 overflow-y-auto font-mono text-[11px] text-emerald-500/80 space-y-1.5 scrollbar-thin">
              {logs.length === 0 ? (
                <p className="text-gray-600">Console idle. Awaiting user interaction...</p>
              ) : (
                logs.map((log, index) => (
                  <p key={index} className="leading-relaxed whitespace-pre-wrap">
                    {log}
                  </p>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================== */}
      {/* MOBILE LAYOUT (below xl)                   */}
      {/* ========================================== */}
      <div className="flex flex-col gap-6 xl:hidden w-full">
        {/* 1. Compact Status Row */}
        <div className="grid grid-cols-3 gap-3 w-full animate-fade-in">
          {/* Last Detection Time */}
          <div className="glass-panel p-2.5 flex items-center justify-between border border-info-val/10 bg-info-val/5 shadow-md rounded-xl">
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Last Detection</span>
              <span className="text-[11px] font-bold text-text-primary font-mono mt-0.5 truncate">
                {(() => {
                  const timeStr = statistics?.last_shot_time;
                  if (!timeStr) return "N/A";
                  const date = new Date(timeStr);
                  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                })()}
              </span>
            </div>
            <Clock className="w-3.5 h-3.5 text-info-val shrink-0 ml-1" />
          </div>

          {/* Current Session */}
          <div className="glass-panel p-2.5 flex items-center justify-between border border-warning-val/10 bg-warning-val/5 shadow-md rounded-xl">
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Session</span>
              <span className="text-[11px] font-bold text-text-primary font-mono mt-0.5 truncate" title={activeSession ? activeSession.name : "None"}>
                {activeSession ? activeSession.name : "None"}
              </span>
            </div>
            <Shield className="w-3.5 h-3.5 text-warning-val shrink-0 ml-1" />
          </div>

          {/* Optical Sensor */}
          <div className="glass-panel p-2.5 flex items-center justify-between border border-success-val/10 bg-success-val/5 shadow-md rounded-xl">
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-bold text-text-disabled uppercase tracking-wider">Sensor</span>
              <span className="text-[11px] font-bold text-text-primary font-mono mt-0.5 truncate">
                {(statistics?.camera_status || "offline").toUpperCase()}
              </span>
            </div>
            <Camera className={`w-3.5 h-3.5 shrink-0 ml-1 ${statistics?.camera_status === "online" ? "text-success-val animate-pulse" : "text-error-val"}`} />
          </div>
        </div>

        {/* 2. Live Camera Integration */}
        <div id="technician-camera-panel-mobile" className="glass-panel p-5">
          <div className="flex justify-between items-center w-full mb-3 border-b border-border-custom pb-2">
            <div className="flex items-center gap-2">
              <Play className="w-4 h-4 text-neon" />
              <h3 className="text-xs font-bold tracking-wider uppercase text-text-primary">Live Camera Integration</h3>
            </div>
            
            <div className="flex items-center gap-2 text-[11px]">
              <span className={`w-1.5 h-1.5 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
              <button
                onClick={handlePingCamera}
                disabled={pingCooldown > 0}
                className="px-2 py-0.5 bg-surface-secondary hover:bg-hover-val text-text-secondary disabled:text-text-disabled border border-border-custom rounded text-[11px] font-mono transition"
              >
                {pingCooldown > 0 ? `PING (${pingCooldown}s)` : "PING"}
              </button>
            </div>
          </div>

          {/* Stage 4-A (A5): stored lane→source mappings, configuration only — no fabricated per-camera status. */}
          <CameraMappingList mappings={cameraMappings} error={cameraMappingsError} />

          {!activeSession ? (
            <div className="flex items-center gap-2.5 p-3 border border-border-custom bg-surface-secondary rounded-lg text-[11px] font-mono text-amber-500">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>No active session. Start one above.</span>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Mobile Lane & Source Selector */}
              <div className="space-y-3.5 col-span-2">
                <div className="grid grid-cols-2 gap-2 items-end">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono uppercase text-text-disabled">Lane</label>
                    <select
                      value={selectedLane}
                      onChange={(e) => onSelectLane?.(parseInt(e.target.value))}
                      disabled={isCameraActive}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-2 py-1 text-[11px] font-mono text-text-primary focus:outline-none focus:border-primary disabled:opacity-50"
                    >
                      {Array.from({ length: 20 }, (_, i) => i + 1).map((laneNum) => (
                        <option key={laneNum} value={laneNum}>
                          Lane {laneNum.toString().padStart(2, "0")}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono uppercase text-text-disabled">Resolution</label>
                    <select
                      value={cameraResolution}
                      onChange={(e) => setCameraResolution(e.target.value)}
                      disabled={isCameraActive}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-1.5 py-1 text-[11px] font-mono text-text-primary focus:outline-none focus:border-primary disabled:opacity-50"
                    >
                      <option value="native">Native</option>
                      <option value="3840x2160">3840x2160</option>
                      <option value="1920x1080">1920x1080</option>
                      <option value="1280x720">1280x720</option>
                      <option value="640x480">640x480</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase text-text-disabled">Camera Source (IP or Index)</label>
                  <input
                    type="text"
                    value={cameraSource}
                    onChange={(e) => setCameraSource(e.target.value)}
                    disabled={isCameraActive}
                    className="w-full bg-surface-secondary border border-border-custom rounded px-2 py-1.5 text-[11px] font-mono text-text-primary focus:outline-none focus:border-primary disabled:opacity-50"
                  />
                </div>

                {/* Mobile Mapping Actions */}
                <div className="pt-2 flex flex-col gap-2 border-t border-white/5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onTestConnection?.(cameraSource)}
                      disabled={isCameraActive || isTestingConnection || !cameraSource}
                      className="px-2 py-1.5 bg-indigo-950/20 border border-indigo-500/20 text-indigo-400 disabled:opacity-50 text-[11px] font-mono font-bold rounded active:scale-95"
                    >
                      {isTestingConnection ? "TESTING..." : "TEST CONN"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveCameraMapping?.(selectedLane, cameraSource)}
                      disabled={isCameraActive || isSavingMapping || !cameraSource}
                      className="px-2 py-1.5 bg-emerald-950/20 border border-emerald-500/20 text-emerald-400 disabled:opacity-50 text-[11px] font-mono font-bold rounded active:scale-95"
                    >
                      {isSavingMapping ? "SAVING..." : "SAVE MAP"}
                    </button>
                  </div>
                  <button
                    onClick={toggleCamera}
                    className={`w-full py-1.5 rounded text-[11px] font-mono font-bold active:scale-95 ${
                      isCameraActive
                        ? "bg-red-600 text-white"
                        : "bg-emerald-600 text-white"
                    }`}
                  >
                    {isCameraActive ? "DISCONNECT CAMERA" : "CONNECT CAMERA"}
                  </button>
                </div>
              </div>

              {isCameraActive && (
                <div className="space-y-2.5">
                  <div className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                    <img
                      src={`${BACKEND_URL}/api/v1/camera/stream`}
                      alt="Camera Video Stream Feed"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/60 rounded text-[11px] font-mono text-neon border border-neon/20 animate-pulse">
                      LIVE
                    </div>
                  </div>

                  <div className="space-y-1 p-2 bg-white/2 border border-white/5 rounded-lg">
                    <div className="flex justify-between text-[11px] font-mono text-gray-400">
                      <span>ZOOM:</span>
                      <span className="text-neon font-bold">{zoomFactor.toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min="1.0"
                      max="3.0"
                      step="0.1"
                      value={zoomFactor}
                      onChange={handleZoomChange}
                      className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  onClick={() => handleCalibrate(false)}
                  disabled={!isCameraActive || isCalibrating}
                  className={`p-2.5 rounded-lg border text-left flex flex-col justify-between min-h-[5.5rem] transition ${
                    !isCameraActive ? "border-border-custom bg-surface-secondary text-text-disabled opacity-70" : "border-primary/30 bg-primary/10 text-text-primary"
                  }`}
                >
                  <span className="text-[11px] font-bold font-mono uppercase">1. Calibrate</span>
                  <span className="text-[11px] font-mono mt-1 opacity-70">Calibrate tags & lock view mapping.</span>
                </button>

                <button
                  onClick={() => handleCalibrate(true)}
                  disabled={!isCameraActive || isCalibrating}
                  className={`p-2.5 rounded-lg border text-left flex flex-col justify-between min-h-[5.5rem] transition ${
                    !isCameraActive ? "border-border-custom bg-surface-secondary text-text-disabled opacity-70" : "border-warning-val/30 bg-warning-val/10 text-text-primary"
                  }`}
                >
                  <span className="text-[11px] font-bold font-mono uppercase">1b. Contour Cal.</span>
                  <span className="text-[11px] font-mono mt-1 opacity-70">Direct paper boundary contour mapping.</span>
                </button>
              </div>

              {/* Technician Workflow Section */}
              <div className="border-t border-white/5 pt-3 mt-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-text-primary mb-2 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-neon animate-pulse" />
                  Technician Workflow
                </h4>
                <div className="grid grid-cols-2 gap-3 w-full">
                  {/* Before Fire Action Card */}
                  <button
                    onClick={handleBeforeFire}
                    disabled={!isCameraActive || isCapturingBeforeFire}
                    className={`flex flex-col justify-between items-start text-left p-3.5 rounded-xl border transition min-h-[8.5rem] shadow-lg group relative overflow-hidden focus:outline-none ${
                      !isCameraActive
                        ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-60"
                        : isCapturingBeforeFire
                        ? "border-info-val/50 bg-info-val/10 text-info-val"
                        : "border-info-val/30 bg-info-val/5 text-text-primary hover:bg-info-val/10 hover:border-info-val/50"
                    }`}
                  >
                    <div className="space-y-1 z-10">
                      <div className="flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-info-val" />
                        <h4 className="text-[11px] font-bold uppercase tracking-wider">📷 Before Fire</h4>
                      </div>
                      <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                        Capture baseline before firing. Creates reference for all future impact detection.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-2 py-1 rounded-lg border mt-2 transition z-10 ${
                      !isCameraActive 
                        ? "bg-surface border-border-custom text-text-disabled" 
                        : isCapturingBeforeFire
                        ? "bg-info-val/20 border-info-val/40 text-info-val animate-pulse"
                        : "bg-info-val/10 border-info-val/20 text-info-val"
                    }`}>
                      {isCapturingBeforeFire ? "CAPTURING..." : "BEFORE FIRE"}
                    </span>
                  </button>

                  {/* Trigger Fired Action Card */}
                  <button
                    onClick={handleFire}
                    disabled={!isCameraActive || !baselineUrl || isDetecting}
                    className={`flex flex-col justify-between items-start text-left p-3.5 rounded-xl border transition min-h-[8.5rem] shadow-lg group relative overflow-hidden focus:outline-none ${
                      !isCameraActive || !baselineUrl
                        ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-60"
                        : isDetecting
                        ? "border-error-val/50 bg-error-val/10 text-error-val"
                        : "border-error-val/30 bg-error-val/5 text-text-primary hover:bg-error-val/10 hover:border-error-val/50"
                    }`}
                  >
                    <div className="space-y-1 z-10">
                      <div className="flex items-center gap-1.5">
                        <Play className="w-4 h-4 text-error-val" />
                        <h4 className="text-[11px] font-bold uppercase tracking-wider">🔥 Trigger Fired</h4>
                      </div>
                      <p className={`text-[11px] leading-tight ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-text-secondary"}`}>
                        Capture post-shot frame. Runs impact localization using stored baseline.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-2 py-1 rounded-lg border mt-2 transition z-10 ${
                      !isCameraActive || !baselineUrl
                        ? "bg-surface border-border-custom text-text-disabled" 
                        : isDetecting
                        ? "bg-error-val/20 border-error-val/40 text-error-val animate-pulse"
                        : "bg-error-val/10 border-error-val/20 text-error-val"
                    }`}>
                      {isDetecting ? "ANALYZING..." : "TRIGGER FIRED"}
                    </span>
                  </button>
                </div>
              </div>

              <div className="border-t border-white/5 pt-2 mt-2 flex justify-between items-center text-[11px] font-mono text-gray-500">
                <span>MANUAL UPLOADS:</span>
                <div className="flex items-center gap-1.5">
                  <label className="text-neon hover:underline cursor-pointer">
                    BASE
                    <input type="file" accept="image/*" onChange={handleBaselineUpload} className="hidden" />
                  </label>
                  <span>|</span>
                  <label className={`text-neon hover:underline cursor-pointer ${!baselineUrl ? "pointer-events-none opacity-40" : ""}`}>
                    ANALYZE
                    <input type="file" accept="image/*" onChange={handleDetectUpload} className="hidden" disabled={!baselineUrl} />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 3. Live Target Visualizer */}
        <LiveTargetView
          cameraOnline={cameraOnline}
          isCameraActive={isCameraActive}
          pingCooldown={pingCooldown}
          handlePingCamera={handlePingCamera}
        />

        {/* 4. System Console Log */}
        <div className="glass-panel p-4">
          <div className="flex items-center justify-between gap-2 mb-2 border-b border-white/5 pb-1">
            <div className="flex items-center gap-1.5 text-gray-400">
              <Terminal className="w-3.5 h-3.5 text-neon" />
              <span className="text-[11px] font-mono tracking-wider uppercase font-bold text-white">System Console Log</span>
            </div>
            <span className="text-[11px] font-mono text-gray-500">STDOUT</span>
          </div>
          
          <div className="h-20 overflow-y-auto font-mono text-[11px] text-emerald-500/80 space-y-1 scrollbar-thin">
            {logs.length === 0 ? (
              <p className="text-gray-600">Console idle.</p>
            ) : (
              logs.map((log, index) => (
                <p key={index} className="leading-normal whitespace-pre-wrap">
                  {log}
                </p>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
}
