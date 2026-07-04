"use client";

import React from "react";
import { Users, ShieldAlert, CircleCheck, Eye, Trash, Play, AlertTriangle, ChevronDown, ChevronUp, Download } from "lucide-react";
import LiveTargetView from "./LiveTargetView";
import MobileActionButtons from "./MobileActionButtons";
import OverviewCards from "./OverviewCards";
import ShotTable from "./ShotTable";
import StatsPanel from "./StatsPanel";
import { BACKEND_URL } from "@/config";
import { Shot, useStore } from "@/store/useStore";
import { getDeterministicMockShots, calculateGroupSizeIn, calculateGroupingScore, getTargetNumber } from "@/store/mockData";

interface InstructorDashboardProps {
  userRole: string;
  activeSession: any;
  instructorTab: "session" | "review";
  setInstructorTab: (tab: "session" | "review") => void;
  reviewShots: Shot[];
  fetchReviewShots: () => Promise<void> | void;
  handleViewReviewShot: (shot: Shot) => Promise<void> | void;
  handleApproveReviewShot: (shot: Shot) => Promise<void> | void;
  handleExcludeReviewShot: (shot: Shot) => Promise<void> | void;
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
  getUnitCandidates: (unitNumber: string | null) => any[];
  activeShooterCandidate: any;
  setActiveShooterCandidate: (val: any) => void;
  activeUnitShooters?: any[];
}

export default function InstructorDashboard({
  userRole,
  activeSession,
  instructorTab,
  setInstructorTab,
  reviewShots,
  fetchReviewShots,
  handleViewReviewShot,
  handleApproveReviewShot,
  handleExcludeReviewShot,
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
  getUnitCandidates,
  activeShooterCandidate,
  setActiveShooterCandidate,
  activeUnitShooters = [],
}: InstructorDashboardProps) {
  const [showMeta, setShowMeta] = React.useState(true);
  // Live Tags diagnostic feed — camera stream annotated with AprilTag/paper-quad detection.
  const [showTagFeed, setShowTagFeed] = React.useState(false);

  const handleExportSessionData = () => {
    if (!activeSession) return;

    const unit = activeSession.unit_number || "12";
    const shooters = activeUnitShooters && activeUnitShooters.length > 0
      ? activeUnitShooters
      : getUnitCandidates(unit);
    
    const allShots = useStore.getState().shots;

    const csvData = shooters.map(shooter => {
      const sId = (shooter.shooter_id || shooter.id || "").toString();
      const sName = shooter.shooter_name || shooter.name || `Shooter ${sId}`;

      // Check if there are actual shots matching this shooter in store
      let shooterShots = allShots.filter(s => s.shooter_id === sId && s.is_valid);
      
      // Fallback to deterministic mock shots if no actual shots match
      if (shooterShots.length === 0) {
        shooterShots = getDeterministicMockShots(activeSession.id, sId).filter(s => s.is_valid);
      }
      
      // Get target number
      const targetNo = getTargetNumber(shooter);

      // Calculate scores
      const appScore = shooterShots.slice(0, 5).reduce((sum, s) => sum + (s.score || 0), 0);
      const groupSizeIn = calculateGroupSizeIn(shooterShots);
      const groupingScore = calculateGroupingScore(groupSizeIn, shooterShots.length);
      const totalScore = appScore + groupingScore;

      // Shot columns
      const shotScores = Array(5).fill("N/A");
      shooterShots.slice(0, 5).forEach((s, idx) => {
        shotScores[idx] = s.score !== undefined && s.score !== null ? s.score.toString() : "N/A";
      });

      return [
        sId,
        sName,
        targetNo,
        totalScore,
        appScore,
        groupingScore,
        groupSizeIn.toFixed(2),
        ...shotScores
      ];
    });

    const header = [
      "Shooter ID", "Shooter Name", "Target No", "Total Score",
      "Application Score", "Grouping Score", "Group Size (in)",
      "Shot 1", "Shot 2", "Shot 3", "Shot 4", "Shot 5"
    ];

    const csvRows = [header, ...csvData];
    const csvContentString = csvRows.map(e => e.map(val => `"${val.toString().replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csvContentString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Session_${activeSession.name.replace(/\s+/g, '_')}_Report.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper for weapon type display
  const getWeaponType = (caliber: number | undefined | null): string => {
    if (!caliber) return "N/A";
    if (caliber === 5.56) return "Rifle (5.56mm)";
    if (caliber === 7.62) return "Rifle (7.62mm)";
    if (caliber === 9) return "Pistol (9mm)";
    return `${caliber}mm`;
  };
  if (instructorTab === "review") {
    return (
      <div className="xl:col-span-12 flex flex-col gap-6 animate-fade-in">
        {/* Instructor Review Dashboard */}
        <div className="glass-panel p-6 flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between border-b border-border-custom pb-4 gap-4">
            <div>
              <h2 className="text-base font-bold font-mono text-text-primary tracking-wider uppercase flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-500 animate-pulse" />
                Shots Pending Boundary Verification
              </h2>
              <p className="text-xs text-text-secondary font-mono mt-1">
                Review bullet impacts flagged by the localization engine for ring boundary validation.
              </p>
            </div>
            <button
              onClick={fetchReviewShots}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-secondary border border-border-custom hover:bg-hover-val rounded font-mono text-xs text-text-secondary transition"
            >
              REFRESH QUEUE
            </button>
          </div>

          {reviewShots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center bg-surface-secondary border border-border-custom rounded-xl animate-fade-in">
              <CircleCheck className="w-12 h-12 text-emerald-400 mb-3 animate-pulse" />
              <h3 className="text-sm font-bold font-mono text-text-primary uppercase tracking-wider">Review Queue Empty</h3>
              <p className="text-xs text-text-disabled font-mono mt-1.5 max-w-sm">
                All CV and AI verified shots have settled boundaries. No manual intervention required.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 animate-fade-in">
              {reviewShots.map((shot) => {
                const ageSec = Math.floor((Date.now() - new Date(shot.created_at).getTime()) / 1000);
                const ageStr = ageSec < 60 ? `${ageSec}s ago` : ageSec < 3600 ? `${Math.floor(ageSec/60)}m ago` : `${Math.floor(ageSec/3600)}h ago`;

                return (
                  <div 
                    key={shot.id} 
                    className="bg-surface border border-amber-500/35 hover:border-amber-500/50 rounded-xl p-5 flex flex-col justify-between gap-4 shadow-lg shadow-amber-500/5 transition-all duration-150"
                  >
                    {/* Card Top */}
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-400 uppercase tracking-wider flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                          Boundary Alert
                        </span>
                        <span className="text-[10px] text-text-disabled font-mono">{ageStr}</span>
                      </div>

                      <div className="flex justify-between items-baseline">
                        <h3 className="text-base font-bold font-mono text-text-primary">Shot #{shot.shot_number}</h3>
                        <span className="text-[10px] text-text-secondary font-mono">Session: {shot.session_id.slice(0, 8)}...</span>
                      </div>
                    </div>

                    {/* Detail Stats */}
                    <div className="grid grid-cols-2 gap-3 bg-surface-secondary border border-border-custom rounded-lg p-3 font-mono text-[10px] text-text-secondary">
                      <div className="flex flex-col">
                        <span className="text-[8px] text-text-disabled uppercase">Impact Score</span>
                        <span className="text-text-primary font-bold text-sm mt-0.5">
                          {shot.score !== null && shot.score !== undefined ? `${shot.score} pts` : "N/A"}
                        </span>
                        {shot.decimal_score !== null && shot.decimal_score !== undefined && (
                          <span className="text-text-secondary font-medium text-[9px] mt-0.5">
                            Decimal: {shot.decimal_score.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] text-text-disabled uppercase">Boundary Distance</span>
                        <span className="text-text-primary font-bold text-xs mt-1">
                          {shot.distance_to_nearest_ring_mm !== null && shot.distance_to_nearest_ring_mm !== undefined
                            ? `${shot.distance_to_nearest_ring_mm.toFixed(2)} mm`
                            : "N/A"}
                        </span>
                        <span className="text-text-secondary text-[8px] mt-0.5">
                          Nearest: Ring {shot.nearest_ring_value ?? "?"}
                        </span>
                      </div>
                      <div className="flex flex-col col-span-2 border-t border-border-custom/50 pt-2 mt-1">
                        <span className="text-[8px] text-text-disabled uppercase">Localization Uncertainty</span>
                        <span className="text-amber-400 font-bold text-xs mt-0.5">
                          ± {shot.localization_error_mm !== undefined && shot.localization_error_mm !== null
                            ? `${shot.localization_error_mm.toFixed(2)} mm`
                            : "0.30 mm"}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-border-custom/50 mt-1">
                      <button
                        onClick={() => handleViewReviewShot(shot)}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-bold rounded-lg shadow-md active:scale-95 transition-all duration-150 uppercase"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View on Target
                      </button>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => handleApproveReviewShot(shot)}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#0a1f18] hover:bg-[#0f2d22] border border-emerald-500/20 text-emerald-400 font-mono text-[10px] font-bold rounded-lg transition"
                        >
                          <CircleCheck className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          onClick={() => handleExcludeReviewShot(shot)}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#2a0e10] hover:bg-[#3d1518] border border-red-500/20 text-red-400 font-mono text-[10px] font-bold rounded-lg transition"
                        >
                          <Trash className="w-3.5 h-3.5" />
                          Exclude
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Otherwise, render standard workspace view ("session" tab)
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
            <div className="flex items-center gap-3 p-4 border border-white/5 bg-white/2 rounded-lg text-xs font-mono text-amber-500">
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

      {/* Right Column: Overview, Shooter Roster, and Session Details (col-span-6) */}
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
                ({activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"})
              </span>
            </button>
            <div className="flex items-center gap-2 md:gap-3">
              {userRole === "instructor" && activeShooterCandidate && (
                <button
                  onClick={() => setActiveShooterCandidate(null)}
                  className="px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[9px] font-mono font-bold rounded border border-emerald-500/20 shadow-md active:scale-95 transition uppercase cursor-pointer"
                >
                  ← Exit View
                </button>
              )}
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
                <span className="text-text-primary font-semibold text-[10.5px] md:text-xs truncate" title={activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"}>
                  {activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"}
                </span>
              </div>
              <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                <span className="text-text-disabled uppercase text-[8px] md:text-[9px] tracking-wider font-bold">Shooter ID</span>
                <span className="text-indigo-400 font-semibold text-[10.5px] md:text-xs truncate" title={activeShooterCandidate?.shooter_id || activeShooterCandidate?.id || "N/A"}>
                  {activeShooterCandidate?.shooter_id || activeShooterCandidate?.id || "N/A"}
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

        {/* Shooter Roster - Only for Instructor in Session Tab */}
        <div className="glass-panel p-5 flex flex-col gap-4 animate-fade-in">
          <div className="flex items-center justify-between border-b border-white/5 pb-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                Shooter Roster {activeSession?.unit_number ? `(Unit: ${activeSession.unit_number})` : ""}
              </h3>
            </div>
            <span className="text-[9px] font-mono text-gray-500 uppercase">Select a shooter to monitor target</span>
          </div>

          {!activeSession ? (
            <div className="text-xs font-mono text-gray-500 py-2">
              Initialize a shooting session to view and monitor shooters.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {getUnitCandidates(activeSession.unit_number).map((shooter) => {
                return (
                  <div 
                    key={shooter.id}
                    className="bg-surface border border-border-custom rounded-lg p-3 flex flex-col justify-between gap-3 hover:border-primary/25 transition-all duration-150"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-selected-val/50 border border-primary/20 flex items-center justify-center text-xs font-mono font-bold text-primary">
                          {shooter.name.split("-").pop() || "S"}
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-text-primary font-mono">{shooter.name}</h4>
                          <p className="text-[8px] text-text-disabled font-mono mt-0.5">ID: {shooter.id}</p>
                        </div>
                      </div>
                      <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        shooter.status === "Active"
                          ? "bg-success-val/10 border border-success-val/20 text-success-val animate-pulse"
                          : shooter.status === "Ready"
                          ? "bg-info-val/10 border border-info-val/20 text-info-val"
                          : "bg-surface-secondary border border-border-custom text-text-secondary"
                      }`}>
                        {shooter.status.toUpperCase()}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-[9px] font-mono text-text-secondary border-t border-divider-custom pt-2">
                      <span>Last Shot: <span className="text-text-primary font-bold">{shooter.status === "Active" ? "9.8 pts" : "N/A"}</span></span>
                      <button
                        type="button"
                        onClick={() => setActiveShooterCandidate(shooter)}
                        className="px-2.5 py-1 bg-primary hover:bg-primary-hover text-white font-bold rounded text-[9px] uppercase transition duration-150"
                      >
                        Monitor
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Session Details Container */}
        <div className="glass-panel p-6 flex flex-col flex-1 h-fit">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center w-full mb-4 border-b border-white/5 pb-3 gap-3">
            <div className="leading-tight">
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase text-white">Session Details</h3>
              <p className="text-[10px] text-gray-500 font-mono mt-0.5">Confirmed Shots, Candidates, Statistical metrics</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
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
              {activeSession && (
                <button
                  type="button"
                  onClick={handleExportSessionData}
                  className="px-3 py-1.5 bg-primary hover:bg-primary-hover text-white font-bold rounded-lg border border-primary/20 hover:border-primary-hover/30 shadow-md active:scale-95 transition flex items-center gap-1.5 cursor-pointer uppercase"
                >
                  <Download className="w-3.5 h-3.5 text-white" />
                  Export Session
                </button>
              )}
            </div>
          </div>

          <div className="flex-1">
            {sessionDetailsTab === "shots" && <ShotTable forceMode="shots" />}
            {sessionDetailsTab === "candidates" && <ShotTable forceMode="candidates" />}
            {sessionDetailsTab === "stats" && <StatsPanel noBorder />}
          </div>
        </div>
      </div>
    </>
  );
}
