"use client";

import React from "react";
import { Users, ShieldAlert, CircleCheck, Eye, Trash, Play, AlertTriangle, ChevronDown, ChevronUp, Download, Upload } from "lucide-react";
import LiveTargetView from "./LiveTargetView";
import CameraFeed from "./CameraFeed";
import MobileActionButtons from "./MobileActionButtons";
import OverviewCards from "./OverviewCards";
import ShotTable from "./ShotTable";
import StatsPanel from "./StatsPanel";
import { UnitAnalyticsView } from "./UnitAnalyticsView";
import { ShooterProfileView } from "./ShooterProfileView";
import { ImportCsvModal } from "./ImportCsvModal";
import { ExportSessionModal } from "./ExportSessionModal";
import RefreshButton from "./RefreshButton";
import { BACKEND_URL } from "@/config";
import { alertDialog } from "@/components/ui/confirm-dialog";
import { Shot, useStore } from "@/store/useStore";
import { getDeterministicMockShots, calculateGroupSizeIn, calculateGroupingScore, getTargetNumber } from "@/store/mockData";

interface InstructorDashboardProps {
  userRole: string;
  activeSession: any;
  instructorTab: "session" | "review";
  setInstructorTab: (tab: "session" | "review") => void;
  reviewShots: Shot[];
  /** Visible failure text for the review-queue fetch (null = healthy). */
  reviewQueueError?: string | null;
  fetchReviewShots: () => Promise<void> | void;
  handleViewReviewShot: (shot: Shot) => Promise<void> | void;
  handleApproveReviewShot: (shot: Shot) => Promise<void> | void;
  /** Kept for the Stage 4-B re-enable; Exclude is disabled in Stage 4-A. */
  handleExcludeReviewShot?: (shot: Shot) => Promise<void> | void;
  isCameraActive: boolean;
  isCapturingBeforeFire: boolean;
  baselineUrl: string | null;
  isDetecting: boolean;
  cameraOnline: boolean;
  pingCooldown: number;
  handlePingCamera: () => Promise<void>;
  cameraSource: string;
  setCameraSource: (src: string) => void;
  cameraResolution: string;
  setCameraResolution: (res: string) => void;
  toggleCamera: () => Promise<void>;
  zoomFactor: number;
  handleZoomChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isCalibrating: boolean;
  handleCalibrate: (contourOnly: boolean) => Promise<void>;
  handleBeforeFire: () => Promise<void>;
  handleFire: () => Promise<void>;
  handleBaselineUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDetectUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  sessionDetailsTab: "shots" | "candidates" | "stats";
  setSessionDetailsTab: (tab: "shots" | "candidates" | "stats") => void;
  activeShooterCandidate: any;
  setActiveShooterCandidate: (candidate: any) => void;
  activeUnitShooters?: any[];
  /** True when the unit roster request failed (honest roster empty state). */
  rosterError?: boolean;
  mobileValidShots?: any[];
  mobileMissedShots?: number;
  mobileGroupingMm?: number;
  mobileGroupingInches?: number;
  mobileTotalScore?: number;
  laneStates?: { [lane: number]: any };
  onStartGrouping?: (laneNum: number) => void;
  onEndGrouping?: (laneNum: number) => void;
  onStartApplication?: (laneNum: number) => void;
  onEndApplication?: (laneNum: number) => void;
  onStartSnap?: (laneNum: number) => void;
  onEndSnap?: (laneNum: number) => void;
  onStartMoving?: (laneNum: number) => void;
  onEndMoving?: (laneNum: number) => void;
  onSwapRoles?: (laneNum: number) => void;
  handleCloseSession: () => Promise<void> | void;
  cameraMappings?: { [lane: number]: string };
  onOpenCreateSession?: () => void;
}

export default function InstructorDashboard({
  userRole,
  activeSession,
  instructorTab,
  setInstructorTab,
  reviewShots,
  reviewQueueError = null,
  fetchReviewShots,
  handleViewReviewShot,
  handleApproveReviewShot,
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
  activeShooterCandidate,
  setActiveShooterCandidate,
  activeUnitShooters = [],
  rosterError = false,
  mobileValidShots = [],
  mobileMissedShots = 0,
  mobileGroupingMm = 0,
  mobileGroupingInches = 0,
  mobileTotalScore = 0,
  laneStates = {},
  onStartGrouping,
  onEndGrouping,
  handleCloseSession,
  onStartApplication,
  onEndApplication,
  onStartSnap,
  onEndSnap,
  onStartMoving,
  onEndMoving,
  onSwapRoles,
  cameraMappings = {},
  onOpenCreateSession,
}: InstructorDashboardProps) {
  const [showMeta, setShowMeta] = React.useState(true);
  const [isRosterExpanded, setIsRosterExpanded] = React.useState(true);
  const [selectedOfflineShooterId, setSelectedOfflineShooterId] = React.useState<string | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = React.useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = React.useState(false);
  const [queueRefreshing, setQueueRefreshing] = React.useState(false);

  const refreshQueue = async () => {
    if (queueRefreshing) return;
    setQueueRefreshing(true);
    try {
      await fetchReviewShots();
    } finally {
      setQueueRefreshing(false);
    }
  };

  // Per-shot pending guard: a shot's review actions are disabled while its
  // own request is in flight, and repeat clicks are ignored (no duplicate
  // submissions).
  const [pendingShotAction, setPendingShotAction] = React.useState<
    Record<string, "view" | "approve">
  >({});

  const runShotAction = async (
    shot: Shot,
    kind: "view" | "approve",
    action: () => Promise<void> | void
  ) => {
    if (pendingShotAction[shot.id]) return;
    setPendingShotAction((prev) => ({ ...prev, [shot.id]: kind }));
    try {
      await action();
    } finally {
      setPendingShotAction((prev) => {
        const next = { ...prev };
        delete next[shot.id];
        return next;
      });
    }
  };

  // Real session shots from the store (the mock generators are never
  // consulted) — used for the roster "last shot" cell. Attribution
  // requires a real shooter_id on the shot; otherwise the value stays
  // honestly unknown.
  const storeShots = useStore((state) => state.shots);
  const lastShotScoreFor = (shooterId: string): number | null => {
    if (!storeShots.some((shot) => shot.shooter_id === shooterId)) return null;
    const mine = storeShots.filter((shot) => shot.shooter_id === shooterId);
    if (mine.length === 0) return null;
    const last = mine.reduce((a, b) => (b.shot_number > a.shot_number ? b : a));
    return last.score !== null && last.score !== undefined ? last.score : null;
  };

  if (instructorTab === "review") {
    return (
      <div className="xl:col-span-12 flex flex-col gap-6 animate-fade-in">
        {/* Instructor Review Dashboard */}
        <div className="glass-panel p-6 flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between border-b border-border-custom pb-4 gap-4">
            <div>
              <h2 className="text-base font-bold text-text-primary tracking-wider uppercase flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-500 animate-pulse" />
                Shots Pending Boundary Verification
              </h2>
              <p className="text-xs text-text-secondary mt-1">
                Review bullet impacts flagged by the localization engine for ring boundary validation.
              </p>
              <p className="text-[11px] text-text-disabled mt-1">
                Approve reinstates a shot as valid on the server. Exclude is unavailable until the
                backend stores review state (planned).
              </p>
            </div>
            <RefreshButton
              onRefresh={() => void refreshQueue()}
              loading={queueRefreshing}
              title="Refresh review queue"
            />
          </div>

          {reviewQueueError ? (
            <div className="flex flex-col items-center justify-center py-16 text-center bg-surface-secondary border border-red-500/30 rounded-xl animate-fade-in">
              <AlertTriangle className="w-12 h-12 text-red-400 mb-3" />
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">Review Queue Unavailable</h3>
              <p className="text-xs text-text-disabled mt-1.5 max-w-md">{reviewQueueError}</p>
              <button
                type="button"
                onClick={() => void refreshQueue()}
                disabled={queueRefreshing}
                className="mt-4 px-4 py-2 bg-error-val/15 border border-red-500/20 hover:bg-red-900/40 disabled:opacity-50 disabled:cursor-not-allowed text-error-val rounded-lg font-mono text-xs font-bold uppercase transition"
              >
                {queueRefreshing ? "Retrying…" : "Retry"}
              </button>
            </div>
          ) : reviewShots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center bg-surface-secondary border border-border-custom rounded-xl animate-fade-in">
              <CircleCheck className="w-12 h-12 text-emerald-400 mb-3 animate-pulse" />
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">Review Queue Empty</h3>
              <p className="text-xs text-text-disabled mt-1.5 max-w-sm">
                The server reports no shots pending review.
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
                        <span className="text-[11px] text-text-disabled font-mono">{ageStr}</span>
                      </div>

                      <div className="flex justify-between items-baseline">
                        <h3 className="text-base font-bold text-text-primary">Shot #{shot.shot_number}</h3>
                        <span className="text-[11px] text-text-secondary font-mono">Session: {shot.session_id.slice(0, 8)}...</span>
                      </div>
                    </div>

                    {/* Detail Stats */}
                    <div className="grid grid-cols-2 gap-3 bg-surface-secondary border border-border-custom rounded-lg p-3 font-mono text-[11px] text-text-secondary">
                      <div className="flex flex-col">
                        <span className="text-[11px] text-text-secondary font-semibold uppercase">Impact Score</span>
                        <span className="text-text-primary font-bold text-sm mt-0.5">
                          {shot.score !== null && shot.score !== undefined ? `${shot.score} pts` : "N/A"}
                        </span>
                        {shot.decimal_score !== null && shot.decimal_score !== undefined && (
                          <span className="text-text-secondary font-medium text-[11px] mt-0.5">
                            Decimal: {shot.decimal_score.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] text-text-secondary font-semibold uppercase">Boundary Distance</span>
                        <span className="text-text-primary font-bold text-xs mt-1">
                          {shot.distance_to_nearest_ring_mm !== null && shot.distance_to_nearest_ring_mm !== undefined
                            ? `${shot.distance_to_nearest_ring_mm.toFixed(2)} mm`
                            : "N/A"}
                        </span>
                        <span className="text-text-secondary text-[11px] mt-0.5">
                          Nearest: Ring {shot.nearest_ring_value ?? "?"}
                        </span>
                      </div>
                      <div className="flex flex-col col-span-2 border-t border-border-custom/50 pt-2 mt-1">
                        <span className="text-[11px] text-text-secondary font-semibold uppercase">Localization Uncertainty</span>
                        <span className="text-amber-400 font-bold text-xs mt-0.5">
                          ± {shot.localization_error_mm !== undefined && shot.localization_error_mm !== null
                            ? `${shot.localization_error_mm.toFixed(2)} mm`
                            : "N/A"}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-border-custom/50 mt-1">
                      <button
                        onClick={() => void runShotAction(shot, "view", () => handleViewReviewShot(shot))}
                        disabled={Boolean(pendingShotAction[shot.id])}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-mono text-xs font-bold rounded-lg shadow-md active:scale-95 transition-all duration-150 uppercase"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {pendingShotAction[shot.id] === "view" ? "Opening…" : "View on Target"}
                      </button>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => void runShotAction(shot, "approve", () => handleApproveReviewShot(shot))}
                          disabled={Boolean(pendingShotAction[shot.id])}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#0a1f18] hover:bg-[#0f2d22] disabled:opacity-50 disabled:cursor-not-allowed border border-emerald-500/20 text-emerald-400 font-mono text-[11px] font-bold rounded-lg transition"
                        >
                          <CircleCheck className="w-3.5 h-3.5" />
                          {pendingShotAction[shot.id] === "approve" ? "Approving…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          title="Unavailable until the backend stores review state (planned)."
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#2a0e10]/60 border border-red-500/20 text-red-400/50 font-mono text-[11px] font-bold rounded-lg cursor-not-allowed"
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

  if (!activeSession) {
    if (selectedOfflineShooterId) {
      return (
        <div className="col-span-1 xl:col-span-12 w-full">
          <ShooterProfileView
            shooterId={selectedOfflineShooterId}
            onBack={() => setSelectedOfflineShooterId(null)}
          />
        </div>
      );
    }
    return (
      <div className="col-span-1 xl:col-span-12 w-full">
        <UnitAnalyticsView
          onSelectShooter={(id) => setSelectedOfflineShooterId(id)}
          onOpenCreateSession={onOpenCreateSession || (() => {})}
        />
      </div>
    );
  }

  const handleExportSessionData = () => {
    if (!activeSession) return;
    setIsExportModalOpen(true);
  };

  // Helper for weapon type display
  const getWeaponType = (caliber: number | undefined | null): string => {
    if (!caliber) return "N/A";
    if (caliber === 5.56) return "Rifle (5.56mm)";
    if (caliber === 7.62) return "Rifle (7.62mm)";
    if (caliber === 9) return "Pistol (9mm)";
    return `${caliber}mm`;
  };


  // Otherwise, render standard workspace view ("session" tab)
  return (
    <>
      {/* 4. Left Column: Target View & Camera Control (col-span-7 - 58% width dominant anchor) */}
      <div className="hidden xl:flex xl:col-span-7 flex-col gap-6 xl:sticky xl:top-[24px] xl:max-h-[calc(100vh-80px)] xl:overflow-y-auto pr-1 scrollbar-thin">
        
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
          selectedShooter={activeShooterCandidate}
        />

        {/* Session Controller Panel (Camera Streaming & Calibration) */}
        <div className="glass-panel p-6">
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

          {/* Live MJPEG preview (shows a placeholder until the camera is started) */}
          <div className="mb-4">
            <CameraFeed />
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
                  <label className="text-[11px] font-mono uppercase text-text-disabled">Camera Source (Index or IP URL)</label>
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
                  <label className="text-[11px] font-mono uppercase text-text-disabled">Resolution</label>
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
                  </select>
                </div>
              </div>

              {/* Start/Stop Camera controls */}
              <div className="pt-2 border-t border-white/5 flex flex-wrap gap-3">
                <button
                  onClick={toggleCamera}
                  className={`flex-1 min-w-[120px] px-4 py-2 font-mono text-xs font-bold rounded shadow transition active:scale-95 ${
                    isCameraActive
                      ? "bg-rose-950/40 hover:bg-rose-900/40 text-rose-400 border border-rose-500/20"
                      : "bg-emerald-950/40 hover:bg-emerald-900/40 text-emerald-400 border border-emerald-500/20"
                  }`}
                >
                  {isCameraActive ? "⏹ STOP CAMERA FEED" : "▶ START CAMERA FEED"}
                </button>
              </div>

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
                    <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 ${!isCameraActive ? "text-info-val/60" : "text-info-val"}`}>
                      2. Before Fire
                    </h4>
                    <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
                      Click before firing shots. Takes a pristine snapshot to serve as the reference for differencing.
                    </p>
                  </div>
                  <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 border ${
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
                    <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 ${!isCameraActive || !baselineUrl ? "text-error-val/60" : "text-error-val"}`}>
                      3. Trigger Fired
                    </h4>
                    <p className={`text-[11px] leading-tight ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-text-secondary"}`}>
                      Click after firing a shot. Snaps the live camera feed and compares it against the "Before Fire" baseline.
                    </p>
                  </div>
                  <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 border ${
                    !isCameraActive || !baselineUrl
                      ? "bg-surface border-border-custom text-text-disabled"
                      : "bg-error-val/10 border-error-val/20 text-error-val"
                  }`}>
                    {isDetecting ? "ANALYZING IMPACT..." : "🔥 TRIGGER FIRED"}
                  </span>
                </button>

              </div>

              {/* Manual file upload fallback */}
              <div className="border-t border-white/5 pt-3 mt-3 flex flex-wrap justify-between items-center gap-2 text-[11px] font-mono text-gray-500">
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

      {/* 5. Right Column: Roster, Profile, Overview, and Session Details (col-span-5 - 42% width) */}
      <div className="xl:col-span-5 flex flex-col gap-6 w-full">
        
        {/* Mobile Stats Row (Visible only on screens < xl) */}
        <div className="xl:hidden grid grid-cols-4 gap-3 w-full animate-fade-in">
          <div className="glass-panel p-2.5 flex flex-col justify-center border border-emerald-500/10 bg-emerald-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
            <span className="text-[11px] font-bold text-emerald-400/80 font-mono tracking-wider uppercase truncate">Shots</span>
            <span className="text-xs font-bold text-emerald-400 font-mono mt-0.5 truncate">
              {activeSession ? `${mobileValidShots.length}/${activeSession.bullets_per_drill || 0}` : "0"}
            </span>
          </div>

          <div className="glass-panel p-2.5 flex flex-col justify-center border border-red-500/10 bg-red-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
            <span className="text-[11px] font-bold text-red-400/80 font-mono tracking-wider uppercase truncate">Missed</span>
            <span className="text-xs font-bold text-red-400 font-mono mt-0.5 truncate font-bold">
              {mobileMissedShots}
            </span>
          </div>

          <div className="glass-panel p-2.5 flex flex-col justify-center border border-blue-500/10 bg-blue-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
            <span className="text-[11px] font-bold text-blue-400/80 font-mono tracking-wider uppercase truncate font-bold">Grouping</span>
            <span className="text-xs font-bold text-blue-400 font-mono mt-0.5 truncate">
              {mobileGroupingMm > 0 ? `${mobileGroupingInches.toFixed(2)}"` : "N/A"}
            </span>
          </div>

          <div className="glass-panel p-2.5 flex flex-col justify-center border border-amber-500/10 bg-amber-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
            <span className="text-[11px] font-bold text-amber-400/80 font-mono tracking-wider uppercase truncate font-bold">Score</span>
            <span className="text-xs font-bold text-amber-400 font-mono mt-0.5 truncate font-bold">
              {mobileTotalScore.toFixed(1)}
            </span>
          </div>
        </div>
        
        {/* 1. Shooter Roster (horizontal list) */}
        <div id="instructor-roster-panel" className="glass-panel p-5 flex flex-col gap-4 animate-fade-in">
          <div className="border-b border-white/5 pb-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsRosterExpanded(!isRosterExpanded)}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left cursor-pointer focus:outline-none group"
              >
                <Users className="w-4 h-4 shrink-0 text-indigo-400 group-hover:text-indigo-300 transition" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider group-hover:text-gray-200 transition">
                  Shooter Roster {activeSession?.unit_number ? `(Unit: ${activeSession.unit_number})` : ""}
                </h3>
                <span className="text-[11px] font-mono text-gray-500 lowercase normal-case">
                  {activeShooterCandidate ? `(Monitoring: ${activeShooterCandidate.shooter_name || activeShooterCandidate.name})` : "(Monitoring: All Shooters)"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setIsRosterExpanded(!isRosterExpanded)}
                className="flex shrink-0 items-center gap-1 text-text-disabled hover:text-text-primary uppercase text-[11px] cursor-pointer focus:outline-none"
              >
                <span>{isRosterExpanded ? "Collapse" : "Expand"}</span>
                {isRosterExpanded ? <ChevronUp className="w-4 h-4 text-neon" /> : <ChevronDown className="w-4 h-4 text-neon" />}
              </button>
            </div>
            <div className="mt-1 hidden text-[11px] font-mono text-gray-500 uppercase sm:block">
              Select a shooter to monitor target
            </div>
          </div>

          {isRosterExpanded && (
            <>
              {!activeSession ? (
                <div className="text-xs font-mono text-gray-500 py-2">
                  Initialize a shooting session to view and monitor shooters.
                </div>
              ) : (
                <div className="w-full animate-fade-in">
                  {(() => {
                    // Stage 4-A: the roster shows exactly the shooters the
                    // backend returned (or the page state derived from it).
                    // The previous mock candidate generator was removed —
                    // when the unit has no real shooters (or the request
                    // failed) the empty state below is shown instead.
                    const rosterShooters = (activeUnitShooters || []).map((s, idx) => ({
                      ...s,
                      lane: s.lane !== undefined && s.lane !== null ? s.lane : (idx + 1)
                    }));

                    if (rosterShooters.length === 0) {
                      return (
                        <div className="text-xs font-mono text-gray-500 py-2">
                          {rosterError
                            ? `Could not load shooters for unit ${activeSession?.unit_number || ""} — the roster request failed.`
                            : "No shooters are assigned to this session's unit."}
                        </div>
                      );
                    }

                    return (
                      <div className="flex flex-row overflow-x-auto gap-4 pb-2 scrollbar-thin scrollbar-thumb-border-custom scrollbar-track-transparent">
                        {rosterShooters.map((shooter, idx) => {
                          const shooterId = shooter.shooter_id || shooter.id;
                          const shooterName = shooter.shooter_name || shooter.name || `Shooter ${shooterId}`;
                          const shooterStatus = shooter.status || "Ready";
                          const isMonitored = activeShooterCandidate && (activeShooterCandidate.shooter_id === shooterId || activeShooterCandidate.id === shooterId);
                          const isAbsent = shooterStatus === "Absent";
                          // Real last-shot score from the session store (only
                          // when the shot carries a real shooter_id) — the
                          // fabricated "9.8 pts" placeholder is gone.
                          const lastShotScore = lastShotScoreFor(shooterId);

                          return (
                            <div 
                              key={`${shooterId}_${idx}`}
                              role="button"
                              tabIndex={isAbsent ? -1 : 0}
                              aria-pressed={isMonitored ? "true" : "false"}
                              onClick={() => {
                                if (isAbsent) return;
                                if (!isMonitored) {
                                  setActiveShooterCandidate(shooter);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (isAbsent) return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  if (!isMonitored) {
                                    setActiveShooterCandidate(shooter);
                                  }
                                }
                              }}
                              className={`rounded-lg p-3 flex flex-col justify-between gap-3 transition-all duration-150 min-w-[280px] max-w-[280px] shrink-0 border focus:outline-none ${
                                isAbsent
                                  ? "bg-surface/30 border-border-custom/40 opacity-70 cursor-not-allowed"
                                  : isMonitored
                                  ? "border-primary bg-primary/5 shadow-md shadow-primary/5 cursor-default focus:ring-1 focus:ring-primary"
                                  : "bg-surface border-border-custom hover:border-primary/50 cursor-pointer focus:ring-1 focus:ring-primary/50"
                              }`}
                            >
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-start justify-between">
                                  <div className="flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-full bg-selected-val/50 border border-primary/20 flex items-center justify-center text-[11px] font-mono font-bold text-primary shrink-0">
                                      {(() => {
                                        const parts = shooterName.trim().split(/\s+/);
                                        if (parts.length > 1) {
                                          return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
                                        }
                                        return shooterName.slice(0, 2).toUpperCase();
                                      })()}
                                    </div>
                                    <h4 className={`text-xs font-bold ${isAbsent ? "text-text-disabled line-through" : "text-text-primary"}`}>{shooterName}</h4>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {isMonitored && (
                                      <span className="bg-primary/20 border border-primary/30 text-primary font-bold px-1.5 py-0.5 rounded text-[11px] uppercase tracking-wider animate-pulse">Viewing</span>
                                    )}
                                    <span className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                      shooterStatus === "Active"
                                        ? "bg-success-val/10 border border-success-val/20 text-success-val animate-pulse"
                                        : shooterStatus === "Ready"
                                        ? "bg-info-val/10 border border-info-val/20 text-info-val"
                                        : shooterStatus === "Absent"
                                        ? "bg-red-950/20 border border-red-500/20 text-red-400"
                                        : "bg-surface-secondary border border-border-custom text-text-secondary"
                                    }`}>
                                      {shooterStatus.toUpperCase()}
                                    </span>
                                  </div>
                                </div>
                                {/* Meta line kept outside the name column so the
                                    11px ID/lane/role chips stay on one line
                                    inside the fixed-width 280px roster card. */}
                                <div className="flex items-center gap-2 pl-9">
                                  <p className="text-[11px] text-text-disabled font-mono">ID: {shooterId}</p>
                                  <span className="text-[11px] font-mono font-bold bg-indigo-950/40 border border-indigo-500/30 text-indigo-400 px-1.5 py-0.2 rounded">
                                    Lane {shooter.lane.toString().padStart(2, '0')}
                                  </span>
                                  {(() => {
                                    const laneState = laneStates[shooter.lane];
                                    if (laneState) {
                                      if (laneState.shooterId === shooterId) {
                                        return (
                                          <span className="text-[11px] font-bold bg-blue-950/60 border border-blue-500/40 text-blue-400 px-1.5 py-0.2 rounded uppercase">
                                            Shooter
                                          </span>
                                        );
                                      } else if (laneState.buddyId === shooterId) {
                                        return (
                                          <span className="text-[11px] font-bold bg-amber-950/60 border border-amber-500/40 text-amber-400 px-1.5 py-0.2 rounded uppercase">
                                            Buddy
                                          </span>
                                        );
                                      }
                                    }
                                    return null;
                                  })()}
                                </div>
                              </div>

                              <div className="flex justify-between items-center text-[11px] font-mono text-text-secondary border-t border-divider-custom pt-2">
                                <span>Last Shot: <span className="text-text-primary font-bold">{lastShotScore !== null ? `${lastShotScore} pts` : "—"}</span></span>
                                {isAbsent ? (
                                  <span className="text-red-400 font-bold uppercase text-[11px] border border-red-500/20 bg-red-950/20 px-1.5 py-0.5 rounded">Absent</span>
                                ) : isMonitored ? (
                                  <span className="text-primary font-bold uppercase text-[11px]">Selected</span>
                                ) : (
                                  <span className="text-text-disabled uppercase text-[11px] tracking-wider group-hover:text-text-secondary">Select to Monitor</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </>
          )}
        </div>

        {/* 2. Session & Shooter Profile */}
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
                ({activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"})
              </span>
            </button>
            <div className="flex items-center gap-2 md:gap-3 self-end sm:self-auto">
              {userRole === "instructor" && activeShooterCandidate && (
                <button
                  onClick={() => setActiveShooterCandidate(null)}
                  className="px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-mono font-bold rounded border border-emerald-500/20 shadow-md active:scale-95 transition uppercase cursor-pointer"
                >
                  ← All Shooters
                </button>
              )}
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
            <div className="flex flex-col gap-3 bg-surface-secondary border border-border-custom rounded-xl p-3 font-mono text-[11px] md:text-[11px] w-full shadow-lg animate-fade-in mt-2">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3">
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Shooter Name</span>
                  <span className="text-text-primary font-semibold text-[11px] md:text-xs truncate" title={activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"}>
                    {activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Shooter ID</span>
                  <span className="text-indigo-400 font-semibold text-[11px] md:text-xs truncate" title={activeShooterCandidate?.shooter_id || activeShooterCandidate?.id || "N/A"}>
                    {activeShooterCandidate?.shooter_id || activeShooterCandidate?.id || "N/A"}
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
                
                {/* Lane-to-Camera Mapping Details */}
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Assigned Lane</span>
                  <span className="text-yellow-500 font-semibold text-[11px] md:text-xs truncate">
                    {activeShooterCandidate?.lane ? `Lane ${activeShooterCandidate.lane.toString().padStart(2, '0')}` : "N/A"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Camera Source IP</span>
                  <span className="text-indigo-400 font-semibold text-[11px] md:text-xs truncate" title={activeShooterCandidate?.lane ? (cameraMappings[activeShooterCandidate.lane] || "Not Mapped") : "N/A"}>
                    {activeShooterCandidate?.lane ? (cameraMappings[activeShooterCandidate.lane] || "Not Mapped") : "N/A"}
                  </span>
                </div>
                <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 md:p-2.5 flex flex-col gap-0.5 transition-all duration-150 hover:bg-surface/80 hover:border-border-custom">
                  <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Camera Status</span>
                  {activeShooterCandidate?.lane ? (
                    (() => {
                      const resolvedSource = cameraMappings[activeShooterCandidate.lane];
                      const isCurrentlyActiveStream = isCameraActive && resolvedSource && (cameraSource === resolvedSource);
                      if (isCurrentlyActiveStream) {
                        return <span className="text-emerald-400 font-bold text-[11px] md:text-xs animate-pulse">CONNECTED</span>;
                      } else if (cameraOnline && resolvedSource && (cameraSource === resolvedSource)) {
                        return <span className="text-emerald-500 font-bold text-[11px] md:text-xs">ONLINE</span>;
                      } else {
                        return <span className="text-red-500 font-semibold text-[11px] md:text-xs">OFFLINE</span>;
                      }
                    })()
                  ) : (
                    <span className="text-text-disabled text-[11px] md:text-xs">N/A</span>
                  )}
                </div>
              </div>

              {/* Integrated Range Controls */}
              {activeSession && (() => {
                // The workflow monitor only renders for a REAL shooter: the
                // selected candidate or the first gun of the loaded unit
                // roster. A placeholder shooter ("Shooter 1", lane 1) would
                // fake an operational lane that does not exist (Stage 4-M).
                const currentShooter = activeShooterCandidate || activeUnitShooters[0];
                if (!currentShooter) {
                  return (
                    <div className="border-t border-white/5 pt-4 mt-2 w-full">
                      <div className="flex items-center gap-1.5 pb-1">
                        <ShieldAlert className="w-3.5 h-3.5 text-neon" />
                        <span className="text-text-primary font-bold uppercase text-[11px] md:text-[11px] tracking-wider">
                          Range Workflow Controls
                        </span>
                      </div>
                      <p className="text-text-disabled text-[11px] font-mono">
                        No shooter is selected and the unit roster is empty — select a shooter to monitor a lane&apos;s range workflow.
                      </p>
                    </div>
                  );
                }
                const monitoredLane = currentShooter?.lane || 1;
                const laneState = laneStates[monitoredLane] || {
                  lane: monitoredLane,
                  shooterId: currentShooter?.id || null,
                  buddyId: activeUnitShooters.find(s => s.lane === monitoredLane && s.id !== currentShooter?.id)?.id || null,
                  round: 1,
                  groupingStatus: "Idle",
                  applicationStatus: "Idle",
                  snapStatus: "Idle",
                  movingStatus: "Idle"
                };
                return (
                  <div className="border-t border-white/5 pt-4 mt-2 space-y-4 w-full">
                    <div className="flex items-center gap-1.5 pb-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-neon" />
                      <span className="text-text-primary font-bold uppercase text-[11px] md:text-[11px] tracking-wider">
                        Range Workflow Controls (Lane {monitoredLane.toString().padStart(2, '0')})
                      </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Left Column (7 cols): Status & Checklist */}
                      <div className="lg:col-span-7 flex flex-col gap-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 flex flex-col gap-0.5">
                            <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Current Shooter</span>
                            <span className="text-text-primary font-bold text-[11px] truncate">
                              {(() => {
                                const shooterObj = activeUnitShooters.find(s => s.id === laneState.shooterId);
                                return shooterObj ? shooterObj.name : laneState.shooterId ? `Shooter ${laneState.shooterId}` : "—";
                              })()}
                            </span>
                          </div>

                          <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 flex flex-col gap-0.5">
                            <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Current Buddy</span>
                            <span className="text-text-primary font-bold text-[11px] truncate">
                              {(() => {
                                const buddyObj = activeUnitShooters.find(s => s.id === laneState.buddyId);
                                return buddyObj ? buddyObj.name : laneState.buddyId ? `Shooter ${laneState.buddyId}` : "N/A";
                              })()}
                            </span>
                          </div>

                          <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 flex flex-col gap-0.5">
                            <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Round</span>
                            <span className="text-indigo-400 font-bold text-[11px] font-mono">
                              Round {laneState.round}
                            </span>
                          </div>

                          <div className="bg-surface/40 border border-border-custom/50 rounded-lg p-2 flex flex-col gap-0.5">
                            <span className="text-text-disabled uppercase text-[11px] tracking-wider font-bold">Round Status</span>
                            <span className="text-indigo-400 font-bold text-[11px] font-mono uppercase truncate">
                              {(() => {
                                if (laneState.groupingStatus === "Active") return "Grouping Active";
                                if (laneState.applicationStatus === "Active") return "Application Active";
                                if (laneState.snapStatus === "Active") return "Snap Active";
                                if (laneState.movingStatus === "Active") return "Moving Active";
                                return "Idle";
                              })()}
                            </span>
                          </div>
                        </div>

                        {/* Round Checklist */}
                        <div className="flex flex-col gap-2 p-2.5 bg-white/2 border border-white/5 rounded-xl text-[11px] font-mono">
                          <div className="text-[11px] font-bold text-text-disabled uppercase tracking-wider mb-0.5">
                            Round Checklist
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {/* Grouping Item */}
                            <div className="flex items-center justify-between p-1.5 rounded bg-surface-secondary/30">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="text-xs font-bold text-neon">
                                  {laneState.groupingStatus === "Completed" ? "☑" : "☐"}
                                </span>
                                <span className={`truncate ${laneState.groupingStatus === "Completed" ? "text-text-primary font-bold line-through opacity-70" : "text-text-primary"}`}>
                                  Grouping
                                </span>
                              </div>
                              <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase border transition-all ${
                                laneState.groupingStatus === "Completed" 
                                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-bold" 
                                  : laneState.groupingStatus === "Active"
                                  ? "bg-blue-500/20 border-blue-500 text-blue-400 font-bold animate-pulse"
                                  : "bg-surface border-border-custom text-text-disabled"
                              }`}>
                                {laneState.groupingStatus === "Completed" ? "Done" : laneState.groupingStatus === "Active" ? "Active" : "Ready"}
                              </span>
                            </div>

                            {/* Application Item */}
                            <div className="flex items-center justify-between p-1.5 rounded bg-surface-secondary/30">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="text-xs font-bold text-neon">
                                  {laneState.applicationStatus === "Completed" ? "☑" : "☐"}
                                </span>
                                <span className={`truncate ${laneState.applicationStatus === "Completed" ? "text-text-primary font-bold line-through opacity-70" : "text-text-primary"}`}>
                                  Application
                                </span>
                              </div>
                              <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase border transition-all ${
                                laneState.applicationStatus === "Completed" 
                                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-bold" 
                                  : laneState.applicationStatus === "Active"
                                  ? "bg-amber-500/20 border-amber-500 text-amber-400 font-bold animate-pulse"
                                  : "bg-surface border-border-custom text-text-disabled"
                              }`}>
                                {laneState.applicationStatus === "Completed" ? "Done" : laneState.applicationStatus === "Active" ? "Active" : "Ready"}
                              </span>
                            </div>

                            {/* Snap Item */}
                            <div className="flex items-center justify-between p-1.5 rounded bg-surface-secondary/30">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="text-xs font-bold text-neon">
                                  {laneState.snapStatus === "Completed" ? "☑" : "☐"}
                                </span>
                                <span className={`truncate ${laneState.snapStatus === "Completed" ? "text-text-primary font-bold line-through opacity-70" : "text-text-primary"}`}>
                                  Snap
                                </span>
                              </div>
                              <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase border transition-all ${
                                laneState.snapStatus === "Completed" 
                                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-bold" 
                                  : laneState.snapStatus === "Active"
                                  ? "bg-purple-500/20 border-purple-500 text-purple-400 font-bold animate-pulse"
                                  : "bg-surface border-border-custom text-text-disabled"
                              }`}>
                                {laneState.snapStatus === "Completed" ? "Done" : laneState.snapStatus === "Active" ? "Active" : "Ready"}
                              </span>
                            </div>

                            {/* Moving Item */}
                            <div className="flex items-center justify-between p-1.5 rounded bg-surface-secondary/30">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="text-xs font-bold text-neon">
                                  {laneState.movingStatus === "Completed" ? "☑" : "☐"}
                                </span>
                                <span className={`truncate ${laneState.movingStatus === "Completed" ? "text-text-primary font-bold line-through opacity-70" : "text-text-primary"}`}>
                                  Moving
                                </span>
                              </div>
                              <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase border transition-all ${
                                laneState.movingStatus === "Completed" 
                                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-bold" 
                                  : laneState.movingStatus === "Active"
                                  ? "bg-cyan-500/20 border-cyan-500 text-cyan-400 font-bold animate-pulse"
                                  : "bg-surface border-border-custom text-text-disabled"
                              }`}>
                                {laneState.movingStatus === "Completed" ? "Done" : laneState.movingStatus === "Active" ? "Active" : "Ready"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Round Progress Bar */}
                        <div className="flex flex-col gap-1 p-2.5 bg-white/2 border border-white/5 rounded-xl text-[11px] font-mono">
                          <div className="flex justify-between items-center text-[11px] font-bold text-text-disabled uppercase tracking-wider">
                            <span>Round Progress</span>
                            <span className="text-white text-[11px] font-bold">
                              {(() => {
                                const completedCount = (laneState.groupingStatus === "Completed" ? 1 : 0) + 
                                                       (laneState.applicationStatus === "Completed" ? 1 : 0) +
                                                       (laneState.snapStatus === "Completed" ? 1 : 0) +
                                                       (laneState.movingStatus === "Completed" ? 1 : 0);
                                return Math.round((completedCount / 4) * 100);
                              })()}%
                            </span>
                          </div>
                          
                          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden border border-white/5 mt-0.5">
                            <div 
                              className={`h-full transition-all duration-300 ${
                                (() => {
                                  const completedCount = (laneState.groupingStatus === "Completed" ? 1 : 0) + 
                                                         (laneState.applicationStatus === "Completed" ? 1 : 0) +
                                                         (laneState.snapStatus === "Completed" ? 1 : 0) +
                                                         (laneState.movingStatus === "Completed" ? 1 : 0);
                                  return completedCount === 0 ? "bg-red-500" : completedCount < 4 ? "bg-amber-500" : "bg-emerald-500 animate-pulse";
                                })()
                              }`}
                              style={{
                                width: `${(() => {
                                  const completedCount = (laneState.groupingStatus === "Completed" ? 1 : 0) + 
                                                         (laneState.applicationStatus === "Completed" ? 1 : 0) +
                                                         (laneState.snapStatus === "Completed" ? 1 : 0) +
                                                         (laneState.movingStatus === "Completed" ? 1 : 0);
                                  return (completedCount / 4) * 100;
                                })()}%`
                              }}
                            />
                          </div>
                          
                          {/* Active Phase Live Counts */}
                          <div className="text-[11px] text-text-secondary mt-0.5 font-bold">
                            {(() => {
                              const targetCount = activeSession?.bullets_per_drill || 5;
                              const allShots = useStore.getState().shots;
                              
                              if (laneState.groupingStatus === "Active") {
                                const count = allShots.filter(
                                  s => s.lane === monitoredLane && 
                                       s.shooter_id === laneState.shooterId && 
                                       laneState.groupingStartedAt &&
                                       new Date(s.created_at).getTime() >= new Date(laneState.groupingStartedAt).getTime() &&
                                       s.is_valid
                                ).length;
                                return `Live Grouping detected: ${count} / ${targetCount}`;
                              }
                              
                              if (laneState.applicationStatus === "Active") {
                                const count = allShots.filter(
                                  s => s.lane === monitoredLane && 
                                       s.shooter_id === laneState.shooterId && 
                                       laneState.applicationStartedAt &&
                                       new Date(s.created_at).getTime() >= new Date(laneState.applicationStartedAt).getTime() &&
                                       s.is_valid
                                ).length;
                                return `Live Application detected: ${count} / ${targetCount}`;
                              }

                              if (laneState.snapStatus === "Active") {
                                const count = allShots.filter(
                                  s => s.lane === monitoredLane && 
                                       s.shooter_id === laneState.shooterId && 
                                       laneState.snapStartedAt &&
                                       new Date(s.created_at).getTime() >= new Date(laneState.snapStartedAt).getTime() &&
                                       s.is_valid
                                ).length;
                                return `Live Snap detected: ${count} / ${targetCount}`;
                              }

                              if (laneState.movingStatus === "Active") {
                                const count = allShots.filter(
                                  s => s.lane === monitoredLane && 
                                       s.shooter_id === laneState.shooterId && 
                                       laneState.movingStartedAt &&
                                       new Date(s.created_at).getTime() >= new Date(laneState.movingStartedAt).getTime() &&
                                       s.is_valid
                                ).length;
                                return `Live Moving detected: ${count} / ${targetCount}`;
                              }
                              
                              return "All active phases idle. Ready to start.";
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Right Column (5 cols): Dedicated Action Control Buttons */}
                      <div className="lg:col-span-5 flex flex-col gap-2 p-3 bg-surface-secondary/30 border border-white/10 rounded-xl shadow-lg">
                        <div className="text-[11px] font-bold text-text-disabled uppercase tracking-wider font-mono border-b border-white/5 pb-1 flex items-center justify-between">
                          <span>Control Actions</span>
                          <span className="text-[11px] text-neon font-bold">LANE {monitoredLane.toString().padStart(2, '0')}</span>
                        </div>

                        <div className="flex flex-col gap-2 pt-1">
                          {/* Grouping Action Button */}
                          {laneState.groupingStatus === "Active" ? (
                            <button
                              type="button"
                              onClick={() => onEndGrouping?.(monitoredLane)}
                              className="w-full px-3 py-2.5 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between bg-red-950/30 border-red-500/50 text-red-400 hover:bg-red-500/20 cursor-pointer shadow-md"
                            >
                              <div className="flex items-center gap-2">
                                <ShieldAlert className="w-4 h-4 shrink-0 animate-bounce" />
                                <span>End Grouping Phase</span>
                              </div>
                              <span className="text-[11px] bg-red-500/20 px-1.5 py-0.5 rounded uppercase font-bold">Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onStartGrouping?.(monitoredLane)}
                              disabled={laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"}
                              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between ${
                                laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"
                                  ? "bg-surface border-border-custom text-text-disabled cursor-not-allowed opacity-50"
                                  : "bg-blue-950/30 border-blue-500/40 text-blue-400 hover:bg-blue-500/20 hover:border-blue-500/70 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span>{laneState.groupingStatus === "Completed" ? "Restart Grouping" : "Start Grouping"}</span>
                              </div>
                              <span className={`text-[11px] px-1.5 py-0.5 rounded uppercase font-bold ${laneState.groupingStatus === "Completed" ? "bg-emerald-500/20 text-emerald-400" : "bg-blue-500/20 text-blue-300"}`}>
                                {laneState.groupingStatus === "Completed" ? "Done" : "Ready"}
                              </span>
                            </button>
                          )}

                          {/* Application Action Button */}
                          {laneState.applicationStatus === "Active" ? (
                            <button
                              type="button"
                              onClick={() => onEndApplication?.(monitoredLane)}
                              className="w-full px-3 py-2.5 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between bg-red-950/30 border-red-500/50 text-red-400 hover:bg-red-500/20 cursor-pointer shadow-md"
                            >
                              <div className="flex items-center gap-2">
                                <ShieldAlert className="w-4 h-4 shrink-0 animate-bounce" />
                                <span>End Application Phase</span>
                              </div>
                              <span className="text-[11px] bg-red-500/20 px-1.5 py-0.5 rounded uppercase font-bold">Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onStartApplication?.(monitoredLane)}
                              disabled={laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"}
                              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between ${
                                laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"
                                  ? "bg-surface border-border-custom text-text-disabled cursor-not-allowed opacity-50"
                                  : "bg-amber-950/30 border-amber-500/40 text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/70 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span>{laneState.applicationStatus === "Completed" ? "Restart Application" : "Start Application"}</span>
                              </div>
                              <span className={`text-[11px] px-1.5 py-0.5 rounded uppercase font-bold ${laneState.applicationStatus === "Completed" ? "bg-emerald-500/20 text-emerald-400" : "bg-amber-500/20 text-amber-300"}`}>
                                {laneState.applicationStatus === "Completed" ? "Done" : "Ready"}
                              </span>
                            </button>
                          )}

                          {/* Snap Action Button */}
                          {laneState.snapStatus === "Active" ? (
                            <button
                              type="button"
                              onClick={() => onEndSnap?.(monitoredLane)}
                              className="w-full px-3 py-2.5 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between bg-red-950/30 border-red-500/50 text-red-400 hover:bg-red-500/20 cursor-pointer shadow-md"
                            >
                              <div className="flex items-center gap-2">
                                <ShieldAlert className="w-4 h-4 shrink-0 animate-bounce" />
                                <span>End Snap Phase</span>
                              </div>
                              <span className="text-[11px] bg-red-500/20 px-1.5 py-0.5 rounded uppercase font-bold">Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onStartSnap?.(monitoredLane)}
                              disabled={laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"}
                              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between ${
                                laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"
                                  ? "bg-surface border-border-custom text-text-disabled cursor-not-allowed opacity-50"
                                  : "bg-purple-950/30 border-purple-500/40 text-purple-400 hover:bg-purple-500/20 hover:border-purple-500/70 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span>{laneState.snapStatus === "Completed" ? "Restart Snap" : "Start Snap"}</span>
                              </div>
                              <span className={`text-[11px] px-1.5 py-0.5 rounded uppercase font-bold ${laneState.snapStatus === "Completed" ? "bg-emerald-500/20 text-emerald-400" : "bg-purple-500/20 text-purple-300"}`}>
                                {laneState.snapStatus === "Completed" ? "Done" : "Ready"}
                              </span>
                            </button>
                          )}

                          {/* Moving Action Button */}
                          {laneState.movingStatus === "Active" ? (
                            <button
                              type="button"
                              onClick={() => onEndMoving?.(monitoredLane)}
                              className="w-full px-3 py-2.5 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between bg-red-950/30 border-red-500/50 text-red-400 hover:bg-red-500/20 cursor-pointer shadow-md"
                            >
                              <div className="flex items-center gap-2">
                                <ShieldAlert className="w-4 h-4 shrink-0 animate-bounce" />
                                <span>End Moving Phase</span>
                              </div>
                              <span className="text-[11px] bg-red-500/20 px-1.5 py-0.5 rounded uppercase font-bold">Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onStartMoving?.(monitoredLane)}
                              disabled={laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"}
                              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between ${
                                laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active"
                                  ? "bg-surface border-border-custom text-text-disabled cursor-not-allowed opacity-50"
                                  : "bg-cyan-950/30 border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-500/70 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span>{laneState.movingStatus === "Completed" ? "Restart Moving" : "Start Moving"}</span>
                              </div>
                              <span className={`text-[11px] px-1.5 py-0.5 rounded uppercase font-bold ${laneState.movingStatus === "Completed" ? "bg-emerald-500/20 text-emerald-400" : "bg-cyan-500/20 text-cyan-300"}`}>
                                {laneState.movingStatus === "Completed" ? "Done" : "Ready"}
                              </span>
                            </button>
                          )}

                          {/* Swap Team / Next Shooter Button - Allowed anytime no active firing drill is running */}
                          <div className="border-t border-white/10 pt-1.5 mt-1">
                            <button
                              type="button"
                              onClick={() => onSwapRoles?.(monitoredLane)}
                              disabled={
                                laneState.groupingStatus === "Active" ||
                                laneState.applicationStatus === "Active" ||
                                laneState.snapStatus === "Active" ||
                                laneState.movingStatus === "Active"
                              }
                              className={`w-full px-3 py-2.5 rounded-lg border text-xs font-mono font-bold transition flex items-center justify-between ${
                                laneState.groupingStatus === "Active" ||
                                laneState.applicationStatus === "Active" ||
                                laneState.snapStatus === "Active" ||
                                laneState.movingStatus === "Active"
                                  ? "bg-surface border-border-custom text-text-disabled cursor-not-allowed opacity-50"
                                  : "bg-emerald-950/40 border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/80 cursor-pointer shadow-lg shadow-emerald-500/10 animate-pulse"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <Users className="w-4 h-4 shrink-0" />
                                <span>Swap Team (Next Shooter)</span>
                              </div>
                              <span className="text-[11px] bg-emerald-500/20 px-1.5 py-0.5 rounded uppercase font-bold text-emerald-300">
                                Swap
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* 3. Overview Cards */}
        <div className="hidden xl:block">
          <OverviewCards selectedShooter={activeShooterCandidate} />
        </div>

        {/* 4. Session Details Container */}
        <div className="glass-panel p-6 flex flex-col flex-1 h-fit">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center w-full mb-4 border-b border-white/5 pb-3 gap-3">
            <div className="leading-tight">
              <h3 className="text-sm font-bold tracking-wider uppercase text-white">Session Details</h3>
              <p className="text-[11px] text-gray-500 font-mono mt-0.5">Confirmed Shots, Candidates, Statistical metrics</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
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
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="px-3 py-1.5 bg-surface-secondary hover:bg-border-custom/30 text-text-primary font-bold rounded-lg border border-border-custom shadow-sm active:scale-95 transition flex items-center gap-1.5 cursor-pointer uppercase text-xs"
              >
                <Upload className="w-3.5 h-3.5 text-primary" />
                Import CSV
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
            {sessionDetailsTab === "shots" && <ShotTable forceMode="shots" selectedShooter={activeShooterCandidate} />}
            {sessionDetailsTab === "candidates" && <ShotTable forceMode="candidates" selectedShooter={activeShooterCandidate} />}
            {sessionDetailsTab === "stats" && <StatsPanel noBorder selectedShooter={activeShooterCandidate} />}
          </div>
        </div>
      </div>

      <ImportCsvModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportSuccess={(data) => {
          if (typeof window !== "undefined") {
            try { localStorage.setItem("taris_user_role", "instructor"); try { localStorage.setItem("pilss_user_role", "instructor"); } catch (e) {} } catch (e) {}
          }
          void alertDialog({
            title: "Session imported",
            description: data.message || "Session imported successfully!",
            tone: "success",
          });
        }}
      />

      <ExportSessionModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        activeSession={activeSession}
        activeUnitShooters={activeUnitShooters}
        shots={useStore.getState().shots}
      />
    </>
  );
}
