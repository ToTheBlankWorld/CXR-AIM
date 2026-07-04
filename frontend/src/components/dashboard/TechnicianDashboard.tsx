"use client";

import React from "react";
import { Play, AlertTriangle, Terminal, ChevronDown, ChevronUp } from "lucide-react";
import LiveTargetView from "./LiveTargetView";
import MobileActionButtons from "./MobileActionButtons";
import OverviewCards from "./OverviewCards";
import ShotTable from "./ShotTable";
import StatsPanel from "./StatsPanel";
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
}: TechnicianDashboardProps) {
  const [showMeta, setShowMeta] = React.useState(true);
  // Live Tags diagnostic feed — camera stream annotated with AprilTag/paper-quad detection.
  const [showTagFeed, setShowTagFeed] = React.useState(false);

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
      {/* Left Column: Visualizer & Calibration Control (col-span-6) */}
      <div className="xl:col-span-6 flex flex-col gap-6 xl:sticky xl:top-[24px] xl:max-h-[calc(100vh-48px)] xl:overflow-y-auto pr-1 scrollbar-thin">
        
        {/* Mobile-only Above-the-fold Action Buttons */}
        <div className="xl:hidden flex flex-col gap-4 w-full">
          {/* Before Fire & Trigger Fired Action Buttons */}
          <MobileActionButtons
            isCameraActive={isCameraActive}
            isCapturingBeforeFire={isCapturingBeforeFire}
            isDetecting={isDetecting}
            baselineUrl={baselineUrl}
            handleBeforeFire={handleBeforeFire}
            handleFire={handleFire}
          />
        </div>

        <LiveTargetView
          cameraOnline={cameraOnline}
          isCameraActive={isCameraActive}
          pingCooldown={pingCooldown}
          handlePingCamera={handlePingCamera}
        />

        {/* Session Controller Panel (Camera Streaming & Calibration) */}
        <div className="glass-panel p-6">
          <div className="flex justify-between items-center w-full mb-4 border-b border-border-custom pb-3">
            <div className="flex items-center gap-2">
              <Play className="w-5 h-5 text-neon" />
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase text-text-primary">Live Camera Integration</h3>
            </div>
            
            {/* Ping Camera Status Button */}
            <div className="flex items-center gap-2.5">
              <span className={`w-2 h-2 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
              <span className="text-[10px] font-mono uppercase text-text-secondary">
                {cameraOnline || isCameraActive ? "Online" : "Offline"}
              </span>
              <button
                onClick={handlePingCamera}
                disabled={pingCooldown > 0}
                className="px-2.5 py-1 bg-surface-secondary hover:bg-hover-val text-text-secondary disabled:text-text-disabled disabled:hover:bg-surface-secondary border border-border-custom rounded text-[9px] font-mono transition"
              >
                {pingCooldown > 0 ? `PING (${pingCooldown}s)` : "PING CAMERA"}
              </button>
            </div>
          </div>

          {!activeSession ? (
            <div className="flex items-center gap-3 p-4 border border-border-custom bg-surface-secondary rounded-lg text-xs font-mono text-amber-500">
              <AlertTriangle className="w-5 h-5 flex-shrink-0" />
              <span>No active shooting session. Click "NEW SESSION" above to begin.</span>
            </div>
          ) : (
            <div className="space-y-4">
              
              {/* Camera Source Selector */}
              <div className="flex gap-2 items-end">
                <div className="flex-1 space-y-1">
                  <label className="text-[9px] font-mono uppercase text-text-disabled">Camera Source (Index or IP URL)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0 (webcam) or http://192.168.1.100:8080/video"
                    value={cameraSource}
                    onChange={(e) => setCameraSource(e.target.value)}
                    disabled={isCameraActive}
                    className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary transition disabled:opacity-50"
                  />
                </div>
                <div className="w-32 md:w-44 space-y-1">
                  <label className="text-[9px] font-mono uppercase text-text-disabled">Resolution</label>
                  <select
                    value={cameraResolution}
                    onChange={(e) => setCameraResolution(e.target.value)}
                    disabled={isCameraActive}
                    className="w-full bg-surface-secondary border border-border-custom rounded px-2 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-primary transition disabled:opacity-50"
                  >
                    <option value="native">Native (Highest)</option>
                    <option value="3840x2160">3840x2160 (4K UHD)</option>
                    <option value="1920x1080">1920x1080 (1080p FHD)</option>
                    <option value="1280x720">1280x720 (720p HD)</option>
                    <option value="640x480">640x480 (VGA)</option>
                  </select>
                </div>
                <button
                  onClick={toggleCamera}
                  className={`px-4 py-1.5 rounded text-xs font-mono font-bold transition-all duration-150 ${
                    isCameraActive
                      ? "bg-red-600 hover:bg-red-500 text-white"
                      : "bg-white/5 border-white/10 hover:bg-white/10 text-gray-300 hover:text-white"
                  }`}
                >
                  {isCameraActive ? "DISCONNECT" : "CONNECT"}
                </button>
              </div>

              {/* Video Preview Feed & Zoom Slider */}
              {isCameraActive && (
                <div className="space-y-3">
                  <div className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                    <img
                      src={`${BACKEND_URL}/api/v1/camera/${showTagFeed ? "tag_stream" : "stream"}`}
                      alt="Camera Video Stream Feed"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 rounded text-[9px] font-mono text-neon border border-neon/20 animate-pulse">
                      {showTagFeed ? "LIVE TAGS" : "LIVE FEED"}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTagFeed((v) => !v)}
                      title="Toggle AprilTag detection overlay stream"
                      className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[9px] font-mono font-bold border transition ${
                        showTagFeed
                          ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
                          : "bg-black/60 text-gray-300 border-white/20 hover:text-white"
                      }`}
                    >
                      TAG VIEW {showTagFeed ? "ON" : "OFF"}
                    </button>
                  </div>

                  {/* Digital Zoom Slider */}
                  <div className="space-y-1.5 p-3 bg-white/2 border border-white/5 rounded-lg">
                    <div className="flex justify-between text-[10px] font-mono text-gray-400">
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
                        accentColor: "#10b981"
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Calibration & Monitoring Actions */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                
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
                    <h4 className={`text-xs font-bold font-mono uppercase tracking-wider mb-1 ${!isCameraActive ? "text-primary/60" : "text-primary"}`}>
                      1. Calibrate Target
                    </h4>
                    <p className={`text-[9px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                      Place target sheet on the wall, then auto-detect corners and lock perspective homography mapping.
                    </p>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded mt-2 border ${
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
                    <h4 className={`text-xs font-bold font-mono uppercase tracking-wider mb-1 ${!isCameraActive ? "text-warning-val/60" : "text-warning-val"}`}>
                      1b. Contour Calibrate
                    </h4>
                    <p className={`text-[9px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                      Bypass AprilTag detection. Direct detection of target paper outer boundaries using contours.
                    </p>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded mt-2 border animate-pulse ${
                    !isCameraActive
                      ? "bg-surface border-border-custom text-text-disabled"
                      : "bg-warning-val/10 border-warning-val/20 text-warning-val"
                  }`}>
                    {isCalibrating ? "ANALYZING..." : "CONTOUR CALIBRATE"}
                  </span>
                </button>

                {/* Capture Before Fire (Reference image) */}
                <button
                  onClick={handleBeforeFire}
                  disabled={!isCameraActive || isCapturingBeforeFire}
                  className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 shadow-lg ${
                    !isCameraActive
                      ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
                      : "border-info-val/30 bg-info-val/10 text-text-primary hover:bg-info-val/15"
                  }`}
                >
                  <div className="mb-2">
                    <h4 className={`text-xs font-bold font-mono uppercase tracking-wider mb-1 ${!isCameraActive ? "text-info-val/60" : "text-info-val"}`}>
                      2. Before Fire
                    </h4>
                    <p className={`text-[9px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                      Click before firing shots. Takes a pristine snapshot to serve as the reference for differencing.
                    </p>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-3 py-1 rounded mt-2 border ${
                    !isCameraActive
                      ? "bg-surface border-border-custom text-text-disabled"
                      : "bg-info-val/10 border-info-val/20 text-info-val"
                  }`}>
                    {isCapturingBeforeFire ? "CAPTURING..." : "📷 BEFORE FIRE"}
                  </span>
                </button>

                {/* Fired snapshot trigger */}
                <button
                  onClick={handleFire}
                  disabled={!isCameraActive || !baselineUrl || isDetecting}
                  className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 shadow-lg ${
                    !isCameraActive || !baselineUrl
                      ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
                      : "border-error-val/30 bg-error-val/10 text-text-primary hover:bg-error-val/15"
                  }`}
                >
                  <div className="mb-2">
                    <h4 className={`text-xs font-bold font-mono uppercase tracking-wider mb-1 ${!isCameraActive || !baselineUrl ? "text-error-val/60" : "text-error-val"}`}>
                      3. Trigger Fired
                    </h4>
                    <p className={`text-[9px] leading-tight ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-text-secondary"}`}>
                      Click after firing a shot. Snaps the live camera feed and compares it against the "Before Fire" baseline.
                    </p>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-3 py-1 rounded mt-2 border ${
                    !isCameraActive || !baselineUrl
                      ? "bg-surface border-border-custom text-text-disabled"
                      : "bg-error-val/10 border-error-val/20 text-error-val"
                  }`}>
                    {isDetecting ? "ANALYZING IMPACT..." : "🔥 TRIGGER FIRED"}
                  </span>
                </button>

              </div>

              {/* Manual file upload fallback */}
              <div className="border-t border-white/5 pt-3 mt-3 flex flex-wrap justify-between items-center gap-2 text-[10px] font-mono text-gray-500 font-mono">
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

      {/* Right Column: Overview, Session Details & Telemetry Logs (col-span-6) */}
      <div className="xl:col-span-6 flex flex-col gap-6">
        {/* Collapsible Session & Shooter Metadata Profile */}
        <div className="w-full">
          <div
            className="w-full flex justify-between items-center bg-surface border border-border-custom rounded-xl p-2.5 md:p-3 font-mono text-[10px] md:text-xs text-text-secondary hover:text-text-primary uppercase tracking-wider transition focus:outline-none"
          >
            <button
              onClick={() => setShowMeta(!showMeta)}
              className="flex items-center gap-2 flex-1 text-left cursor-pointer"
            >
              <span className={`w-2 h-2 rounded-full bg-neon ${showMeta ? "animate-pulse" : ""} neon-glow`} />
              <span className="font-bold text-text-primary">Session & Shooter Profile</span>
              <span className="text-[9px] text-text-disabled lowercase normal-case text-indigo-400 font-bold">
                (All Shooters)
              </span>
            </button>
            <div className="flex items-center gap-2 md:gap-3">
              <button
                onClick={() => setShowMeta(!showMeta)}
                className="flex items-center gap-1 text-text-disabled hover:text-text-primary uppercase text-[9px] cursor-pointer"
              >
                <span>{showMeta ? "Collapse" : "Expand"}</span>
                {showMeta ? <ChevronUp className="w-4 h-4 text-neon" /> : <ChevronDown className="w-4 h-4 text-neon" />}
              </button>
            </div>
          </div>

          {showMeta && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3 bg-surface-secondary border border-border-custom rounded-xl p-3 font-mono text-[10px] md:text-[11px] w-full shadow-lg animate-fade-in mt-2">
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Shooter Name</span>
                <span className="text-text-primary font-semibold text-[10.5px] md:text-xs truncate" title="All Shooters">
                  All Shooters
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Shooter ID</span>
                <span className="text-indigo-400 font-semibold text-[10.5px] md:text-xs truncate" title="N/A">
                  N/A
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Unit</span>
                <span className="text-emerald-400 font-semibold text-[10.5px] md:text-xs truncate" title={activeSession?.unit_number || "N/A"}>
                  {activeSession?.unit_number || "N/A"}
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Drill Type</span>
                <span className="text-amber-400 font-semibold text-[10.5px] md:text-xs uppercase truncate" title={activeSession?.drill_type || "N/A"}>
                  {activeSession?.drill_type || "N/A"}
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Range</span>
                <span className="text-sky-400 font-semibold text-[10.5px] md:text-xs truncate" title={activeSession?.session_range || "N/A"}>
                  {activeSession?.session_range || "N/A"}
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Weapon Type</span>
                <span className="text-rose-400 font-semibold text-[10.5px] md:text-xs truncate" title={getWeaponType(activeSession?.bullet_caliber)}>
                  {getWeaponType(activeSession?.bullet_caliber)}
                </span>
              </div>
            </div>
          )}
        </div>

        <OverviewCards />

        {/* Session Details Container */}
        <div className="glass-panel p-6 flex flex-col flex-1 h-fit">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center w-full mb-4 border-b border-white/5 pb-3 gap-3">
            <div className="leading-tight">
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase text-white">Session Details</h3>
              <p className="text-[10px] text-gray-500 font-mono mt-0.5">Confirmed Shots, Candidates, Statistical metrics</p>
            </div>
            <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setSessionDetailsTab("shots")}
                className={`px-3 py-1.5 rounded-lg border transition font-bold ${
                  sessionDetailsTab === "shots"
                    ? "bg-neon/15 border-neon text-neon"
                    : "bg-white/2 border-white/10 text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                Confirmed Shots
              </button>
              <button
                type="button"
                onClick={() => setSessionDetailsTab("candidates")}
                className={`px-3 py-1.5 rounded-lg border transition font-bold ${
                  sessionDetailsTab === "candidates"
                    ? "bg-neon/15 border-neon text-neon"
                    : "bg-white/2 border-white/10 text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                Candidates
              </button>
              <button
                type="button"
                onClick={() => setSessionDetailsTab("stats")}
                className={`px-3 py-1.5 rounded-lg border transition font-bold ${
                  sessionDetailsTab === "stats"
                    ? "bg-neon/15 border-neon text-neon"
                    : "bg-white/2 border-white/10 text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                Statistical Metrics
              </button>
            </div>
          </div>

          <div className="flex-1">
            {sessionDetailsTab === "shots" && <ShotTable forceMode="shots" />}
            {sessionDetailsTab === "candidates" && <ShotTable forceMode="candidates" />}
            {sessionDetailsTab === "stats" && <StatsPanel noBorder />}
          </div>
        </div>

        {/* Telemetry Log Console */}
        <div className="glass-panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-white/5 pb-2">
            <div className="flex items-center gap-2 text-gray-400">
              <Terminal className="w-4 h-4 text-neon" />
              <span className="text-xs font-mono tracking-wider uppercase font-bold text-white">System Console Log</span>
            </div>
            <span className="text-[9px] font-mono text-gray-500 uppercase whitespace-nowrap">SYS_LOGS // STDOUT</span>
          </div>
          
          <div className="h-24 overflow-y-auto font-mono text-[10px] text-emerald-500/80 space-y-1.5 scrollbar-thin">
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
    </>
  );
}
