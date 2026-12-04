"use client";

import React from "react";
import { Play, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react";
import { BACKEND_URL } from "@/config";
import LiveTargetView from "./LiveTargetView";
import MobileActionButtons from "./MobileActionButtons";
import ShotTable from "./ShotTable";
import StatsPanel from "./StatsPanel";
import OverviewCards from "./OverviewCards";
import { ShooterProfileView } from "./ShooterProfileView";
import { Shot } from "@/store/useStore";

interface ShooterDashboardProps {
  userRole: string;
  activeShooterCandidate: any | null;
  setActiveShooterCandidate: (val: any) => void;
  activeSession: any;
  mobileValidShots: any[];
  mobileMissedShots: number;
  mobileGroupingMm: number;
  mobileGroupingInches: number;
  mobileTotalScore: number;
  handleBeforeFire: () => void;
  handleFire: () => void;
  isCameraActive: boolean;
  isCapturingBeforeFire: boolean;
  baselineUrl: string | null;
  isDetecting: boolean;
  cameraOnline: boolean;
  pingCooldown: number;
  handlePingCamera: () => Promise<void>;
  sessionDetailsTab: string;
  setSessionDetailsTab: (tab: "shots" | "candidates" | "stats") => void;
  showCameraControls: boolean;
  setShowCameraControls: (val: boolean) => void;
  isCalibrating: boolean;
  handleCalibrate: (contourOnly: boolean) => void;
  zoomFactor: number;
  handleZoomChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  getWeaponType: (caliber: any) => string;
}

export default function ShooterDashboard({
  userRole,
  activeShooterCandidate,
  setActiveShooterCandidate,
  activeSession,
  mobileValidShots,
  mobileMissedShots,
  mobileGroupingMm,
  mobileGroupingInches,
  mobileTotalScore,
  handleBeforeFire,
  handleFire,
  isCameraActive,
  isCapturingBeforeFire,
  baselineUrl,
  isDetecting,
  cameraOnline,
  pingCooldown,
  handlePingCamera,
  sessionDetailsTab,
  setSessionDetailsTab,
  showCameraControls,
  setShowCameraControls,
  isCalibrating,
  handleCalibrate,
  zoomFactor,
  handleZoomChange,
  getWeaponType,
}: ShooterDashboardProps) {
  const [showMeta, setShowMeta] = React.useState(true);

  if (!activeSession) {
    // Stage 4-A: the hardcoded "DEMO001" identity fallback is gone. A
    // profile is only opened for a real selected shooter; otherwise the
    // honest empty state below is shown (no fabricated person).
    const sId = activeShooterCandidate?.shooter_id || activeShooterCandidate?.id || null;
    if (!sId) {
      return (
        <div className="col-span-1 xl:col-span-12 w-full">
          <div className="glass-panel p-8 flex flex-col items-center justify-center text-center gap-2 animate-fade-in">
            <h3 className="text-sm font-bold uppercase tracking-wider text-text-primary">
              No Shooter Selected
            </h3>
            <p className="text-xs font-mono text-text-disabled max-w-md leading-5">
              Profile analytics are shown for a real roster shooter only. Select a shooter from the
              session bar, or start a session so the unit roster can load.
            </p>
          </div>
        </div>
      );
    }
    return (
      <div className="col-span-1 xl:col-span-12 w-full">
        <ShooterProfileView shooterId={sId} onBack={() => {}} />
      </div>
    );
  }

  return (
    <>
      {/* Mobile View Layout (Visible only on screens < xl) */}
      <div className="xl:hidden flex flex-col gap-4 col-span-1 w-full animate-fade-in">
        {userRole === "instructor" && activeShooterCandidate && (
          <div className="bg-emerald-950/45 border border-emerald-500/30 rounded-lg p-2.5 flex justify-between items-center gap-2">
            <div className="truncate">
              <h2 className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">Monitoring Shooter</h2>
              <span className="text-[11px] font-bold text-white font-mono truncate">
                {activeShooterCandidate.shooter_name || activeShooterCandidate.name}
              </span>
            </div>
            <button
              onClick={() => setActiveShooterCandidate(null)}
              className="px-2 py-0.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-mono font-bold rounded border border-emerald-500/20 active:scale-95 transition uppercase"
            >
              Exit
            </button>
          </div>
        )}

        {/* Above-the-fold Container */}
        <div className="flex flex-col gap-4">
          {/* Stats Row */}
          <div className="grid grid-cols-4 gap-3 w-full">
            <div className="glass-panel p-2.5 flex flex-col justify-center border border-emerald-500/10 bg-emerald-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
              <span className="text-[11px] font-bold text-emerald-400 font-mono tracking-wider uppercase truncate">Shots</span>
              <span className="text-sm font-bold text-emerald-400 font-mono mt-0.5 truncate">
                {activeSession ? `${mobileValidShots.length}/${activeSession.bullets_per_drill || 0}` : "0"}
              </span>
            </div>

            <div className="glass-panel p-2.5 flex flex-col justify-center border border-red-500/10 bg-red-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
              <span className="text-[11px] font-bold text-red-400 font-mono tracking-wider uppercase truncate">Missed</span>
              <span className="text-sm font-bold text-red-400 font-mono mt-0.5 truncate font-bold">
                {mobileMissedShots}
              </span>
            </div>

            <div className="glass-panel p-2.5 flex flex-col justify-center border border-blue-500/10 bg-blue-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
              <span className="text-[11px] font-bold text-blue-400 font-mono tracking-wider uppercase truncate">Grouping</span>
              <span className="text-sm font-bold text-blue-400 font-mono mt-0.5 truncate">
                {mobileGroupingMm > 0 ? `${mobileGroupingInches.toFixed(2)}"` : "N/A"}
              </span>
            </div>

            <div className="glass-panel p-2.5 flex flex-col justify-center border border-amber-500/10 bg-amber-950/5 shadow-lg min-h-[52px] text-center rounded-xl">
              <span className="text-[11px] font-bold text-amber-400 font-mono tracking-wider uppercase truncate">Score</span>
              <span className="text-sm font-bold text-amber-400 font-mono mt-0.5 truncate font-bold">
                {mobileTotalScore.toFixed(1)}
              </span>
            </div>
          </div>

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

        {/* Scrollable Details & Images (below the fold) */}
        <div className="mt-4 flex flex-col gap-6">

          {/* 1. Session Details Component */}
          <div className="glass-panel p-4 flex flex-col h-fit">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center w-full mb-4 border-b border-white/5 pb-3 gap-3">
              <div className="leading-tight">
                <h3 className="text-xs font-bold tracking-wider uppercase text-white">Session Details</h3>
                <p className="text-[11px] text-gray-500 font-mono mt-0.5">Confirmed Shots, Candidates, Statistical metrics</p>
              </div>
              <div className="flex flex-wrap gap-1 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setSessionDetailsTab("shots")}
                  className={`px-2 py-1 rounded-lg border transition font-bold ${
                    sessionDetailsTab === "shots"
                      ? "bg-neon/15 border-neon text-neon"
                      : "bg-white/2 border-white/10 text-gray-400 hover:text-white"
                  }`}
                >
                  Confirmed
                </button>
                {userRole !== "shooter" && (
                  <button
                    type="button"
                    onClick={() => setSessionDetailsTab("candidates")}
                    className={`px-2 py-1 rounded-lg border transition font-bold ${
                      sessionDetailsTab === "candidates"
                        ? "bg-neon/15 border-neon text-neon"
                        : "bg-white/2 border-white/10 text-gray-400 hover:text-white"
                    }`}
                  >
                    Candidates
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSessionDetailsTab("stats")}
                  className={`px-2 py-1 rounded-lg border transition font-bold ${
                    sessionDetailsTab === "stats"
                      ? "bg-neon/15 border-neon text-neon"
                      : "bg-white/2 border-white/10 text-gray-400 hover:text-white"
                  }`}
                >
                  Metrics
                </button>
              </div>
            </div>

            <div className="flex-1">
              {sessionDetailsTab === "shots" && <ShotTable forceMode="shots" selectedShooter={activeShooterCandidate} />}
              {sessionDetailsTab === "candidates" && <ShotTable forceMode="candidates" selectedShooter={activeShooterCandidate} />}
              {sessionDetailsTab === "stats" && <StatsPanel noBorder selectedShooter={activeShooterCandidate} />}
            </div>
          </div>

          {/* 2. Live Target View Image Visualizer */}
          <LiveTargetView
            cameraOnline={cameraOnline}
            isCameraActive={isCameraActive}
            pingCooldown={pingCooldown}
            handlePingCamera={handlePingCamera}
            selectedShooter={activeShooterCandidate}
          />

          {/* 3. Camera Configuration & Calibration Component */}
          <div className="glass-panel p-5">
            <button
              type="button"
              onClick={() => setShowCameraControls(!showCameraControls)}
              className="flex justify-between items-center w-full font-mono text-xs font-bold text-gray-300 hover:text-white uppercase tracking-wider transition focus:outline-none"
            >
              <div className="flex items-center gap-2">
                <Play className="w-4 h-4 text-neon" />
                <span>Camera Configuration & Calibration</span>
              </div>
              <span className="text-[11px] font-mono text-gray-500">
                {showCameraControls ? "COLLAPSE [-]" : "EXPAND [+]"}
              </span>
            </button>

            {showCameraControls && (
              <div className="mt-4 border-t border-white/5 pt-4">
                <div className="flex justify-between items-center w-full mb-4 border-b border-white/5 pb-3">
                  <div className="flex items-center gap-2">
                    <Play className="w-5 h-5 text-neon" />
                    <h3 className="text-sm font-bold tracking-wider uppercase">Live Camera Integration</h3>
                  </div>

                  {/* Ping Camera Status Button */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-2 h-2 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
                    <span className="text-[11px] font-mono uppercase text-gray-400">
                      {cameraOnline || isCameraActive ? "Online" : "Offline"}
                    </span>
                    <button
                      onClick={handlePingCamera}
                      disabled={pingCooldown > 0}
                      className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-gray-300 disabled:text-gray-600 disabled:hover:bg-white/5 border border-white/10 rounded text-[11px] font-mono transition"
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
                    {/* Active Session & Details for Shooter */}
                    <div className="bg-surface-secondary border border-border-custom rounded-lg p-3.5 font-mono text-[11px] text-text-secondary flex flex-col gap-2 shadow-inner">
                      <div className="flex justify-between items-center border-b border-divider-custom pb-1.5">
                        <span className="text-[11px] font-bold text-text-primary uppercase tracking-wider">
                          Session: {activeSession.name}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold">
                          Caliber: {activeSession.bullet_caliber}mm
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-2 gap-x-4">
                        {activeSession.unit_number && (
                          <div className="flex flex-col">
                            <span className="text-[11px] text-text-disabled uppercase">Unit Number</span>
                            <span className="text-text-primary font-semibold text-[11px]">{activeSession.unit_number}</span>
                          </div>
                        )}
                        {activeSession.session_date && (
                          <div className="flex flex-col">
                            <span className="text-[11px] text-text-disabled uppercase">Date & Time</span>
                            <span className="text-text-primary font-semibold text-[11px]">{activeSession.session_date.replace("T", " ")}</span>
                          </div>
                        )}
                        {activeSession.session_range && (
                          <div className="flex flex-col">
                            <span className="text-[11px] text-text-disabled uppercase">Range (Distance)</span>
                            <span className="text-text-primary font-semibold text-[11px]">{activeSession.session_range}</span>
                          </div>
                        )}
                        {activeSession.drill_type && (
                          <div className="flex flex-col">
                            <span className="text-[11px] text-text-disabled uppercase">Drill Type</span>
                            <span className="text-text-primary font-semibold text-[11px] capitalize">{activeSession.drill_type}</span>
                          </div>
                        )}
                        {activeSession.bullets_per_drill && (
                          <div className="flex flex-col">
                            <span className="text-[11px] text-text-disabled uppercase">Bullets Limit</span>
                            <span className="text-text-primary font-semibold text-[11px]">{activeSession.bullets_per_drill} shots</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Capture Before Fire */}
                    <button
                      onClick={handleBeforeFire}
                      disabled={!isCameraActive || isCapturingBeforeFire}
                      className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 w-full ${
                        !isCameraActive
                          ? "border-neutral-900 bg-neutral-800 text-white/50 cursor-not-allowed dark:opacity-45 dark:border-white/5 dark:bg-white/2 dark:text-gray-500"
                          : "border-blue-900 bg-blue-800 text-white hover:bg-blue-700 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200 dark:hover:bg-blue-900/40"
                      }`}
                    >
                      <div className="mb-2">
                        <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 font-bold ${!isCameraActive ? "text-blue-300 dark:text-blue-400" : "text-white dark:text-blue-400"}`}>
                          Before Fire
                        </h4>
                        <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-neutral-400 dark:text-gray-500" : "text-white/80 dark:text-text-secondary"}`}>
                          Click before firing shots. Takes a pristine snapshot to serve as the reference for differencing.
                        </p>
                      </div>
                      <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 uppercase font-bold border ${
                        !isCameraActive
                          ? "bg-blue-900/40 border-blue-850 text-blue-300 dark:bg-blue-600 dark:border-none dark:text-white"
                          : "bg-white/15 border-white/20 text-white dark:bg-blue-600 dark:hover:bg-blue-500 dark:border-none"
                      }`}>
                        Before Fire
                      </span>
                    </button>

                    {/* Fired snapshot trigger */}
                    <button
                      onClick={handleFire}
                      disabled={!isCameraActive || !baselineUrl || isDetecting}
                      className={`flex-col flex justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 w-full ${
                        !isCameraActive || !baselineUrl
                          ? "border-neutral-900 bg-neutral-800 text-white/50 cursor-not-allowed dark:opacity-45 dark:border-white/5 dark:bg-white/2 dark:text-gray-500"
                          : "border-red-900 bg-red-800 text-white hover:bg-red-700 dark:border-red-500/20 dark:bg-red-950/20 dark:text-red-200 dark:hover:bg-red-900/40"
                      }`}
                    >
                      <div className="mb-2">
                        <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 font-bold ${!isCameraActive || !baselineUrl ? "text-red-300 dark:text-red-400" : "text-white dark:text-red-400"}`}>
                          Trigger Fired
                        </h4>
                        <p className={`text-[11px] leading-tight ${!isCameraActive || !baselineUrl ? "text-neutral-400 dark:text-gray-500" : "text-white/80 dark:text-text-secondary"}`}>
                          Click after firing a shot. Snaps the live camera feed and compares it against the "Before Fire" baseline.
                        </p>
                      </div>
                      <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 uppercase font-bold border ${
                        !isCameraActive || !baselineUrl
                          ? "bg-red-900/40 border-red-850 text-red-300 dark:bg-red-600 dark:border-none dark:text-white"
                          : "bg-white/15 border-white/20 text-white dark:bg-red-600 dark:hover:bg-red-500 dark:border-none"
                      }`}>
                        Trigger Fired
                      </span>
                    </button>

                    {/* Calibration Trigger Panel */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-divider-custom">
                      <button
                        onClick={() => handleCalibrate(false)}
                        disabled={!isCameraActive || isCalibrating}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-primary hover:bg-primary-hover text-white font-mono text-xs font-bold rounded-lg shadow-md active:scale-95 transition-all duration-150 uppercase"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isCalibrating ? "Calibrating..." : "Calibrate perspective"}
                      </button>
                      <button
                        onClick={() => handleCalibrate(true)}
                        disabled={!isCameraActive || isCalibrating}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-surface-secondary border border-border-custom hover:bg-hover-val text-text-secondary font-mono text-xs font-bold rounded-lg active:scale-95 transition uppercase"
                      >
                        Contour Detection Only (No tags)
                      </button>
                    </div>

                    {/* Video Preview Feed & Zoom Slider */}
                    {isCameraActive && (
                      <div className="space-y-3 pt-2 border-t border-divider-custom">
                        <div className="relative border border-border-custom rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                          <img
                            src={`${BACKEND_URL}/api/v1/camera/stream`}
                            alt="Camera Video Stream Feed"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 rounded text-[11px] font-mono text-neon border border-neon/20 animate-pulse">
                            LIVE FEED
                          </div>
                        </div>

                        <div className="space-y-1.5 p-3 bg-surface border border-border-custom rounded-lg">
                          <div className="flex justify-between text-[11px] font-mono text-text-secondary">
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
                            className="w-full h-1.5 bg-surface-secondary border border-border-custom rounded-lg appearance-none cursor-pointer accent-neon"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Desktop View Layout - Left Column (col-span-7 - 58% width dominant anchor) */}
      <div className="hidden xl:flex xl:col-span-7 flex-col gap-6 xl:sticky xl:top-[24px] xl:max-h-[calc(100vh-80px)] xl:overflow-y-auto pr-1 scrollbar-thin">
        <LiveTargetView
          cameraOnline={cameraOnline}
          isCameraActive={isCameraActive}
          pingCooldown={pingCooldown}
          handlePingCamera={handlePingCamera}
          selectedShooter={activeShooterCandidate}
        />

        {/* Primary Action Triggers (Before Fire & Trigger Fired) */}
        <MobileActionButtons
          isCameraActive={isCameraActive}
          isCapturingBeforeFire={isCapturingBeforeFire}
          isDetecting={isDetecting}
          baselineUrl={baselineUrl}
          handleBeforeFire={handleBeforeFire}
          handleFire={handleFire}
        />

        {/* Collapsible Session Controller Panel (Camera Streaming & Calibration) */}
        <div className="glass-panel p-5">
          <button
            type="button"
            onClick={() => setShowCameraControls(!showCameraControls)}
            className="flex justify-between items-center w-full font-mono text-xs font-bold text-gray-300 hover:text-white uppercase tracking-wider transition focus:outline-none"
          >
            <div className="flex items-center gap-2">
              <Play className="w-4 h-4 text-neon" />
              <span>Camera Configuration & Calibration</span>
            </div>
            <span className="text-[11px] font-mono text-gray-500">
              {showCameraControls ? "COLLAPSE [-]" : "EXPAND [+]"}
            </span>
          </button>

          {showCameraControls && (
            <div className="mt-4 border-t border-white/5 pt-4">
              <div className="flex justify-between items-center w-full mb-4 border-b border-white/5 pb-3">
                <div className="flex items-center gap-2">
                  <Play className="w-5 h-5 text-neon" />
                  <h3 className="text-sm font-bold tracking-wider uppercase">Live Camera Integration</h3>
                </div>

                {/* Ping Camera Status Button */}
                <div className="flex items-center gap-2.5">
                  <span className={`w-2 h-2 rounded-full ${cameraOnline || isCameraActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
                  <span className="text-[11px] font-mono uppercase text-gray-400">
                    {cameraOnline || isCameraActive ? "Online" : "Offline"}
                  </span>
                  <button
                    onClick={handlePingCamera}
                    disabled={pingCooldown > 0}
                    className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-gray-300 disabled:text-gray-600 disabled:hover:bg-white/5 border border-white/10 rounded text-[11px] font-mono transition"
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
                  {/* Capture Before Fire (Reference image) */}
                  <button
                    onClick={handleBeforeFire}
                    disabled={!isCameraActive || isCapturingBeforeFire}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 w-full ${
                      !isCameraActive
                        ? "border-neutral-900 bg-neutral-800 text-white/50 cursor-not-allowed dark:opacity-45 dark:border-white/5 dark:bg-white/2 dark:text-gray-500"
                        : "border-blue-900 bg-blue-800 text-white hover:bg-blue-700 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200 dark:hover:bg-blue-900/40"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 font-bold ${!isCameraActive ? "text-blue-300 dark:text-blue-400" : "text-white dark:text-blue-400"}`}>
                        Before Fire
                      </h4>
                      <p className={`text-[11px] leading-tight ${!isCameraActive ? "text-neutral-400 dark:text-gray-500" : "text-white/80 dark:text-text-secondary"}`}>
                        Click before firing shots. Takes a pristine snapshot to serve as the reference for differencing.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 uppercase font-bold border ${
                      !isCameraActive
                        ? "bg-blue-900/40 border-blue-850 text-blue-300 dark:bg-blue-600 dark:border-none dark:text-white"
                        : "bg-white/15 border-white/20 text-white dark:bg-blue-600 dark:hover:bg-blue-500 dark:border-none"
                    }`}>
                      Before Fire
                    </span>
                  </button>

                  {/* Fired snapshot trigger */}
                  <button
                    onClick={handleFire}
                    disabled={!isCameraActive || !baselineUrl || isDetecting}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition min-h-[8.5rem] pb-3 w-full ${
                      !isCameraActive || !baselineUrl
                        ? "border-neutral-900 bg-neutral-800 text-white/50 cursor-not-allowed dark:opacity-45 dark:border-white/5 dark:bg-white/2 dark:text-gray-500"
                        : "border-red-900 bg-red-800 text-white hover:bg-red-700 dark:border-red-500/20 dark:bg-red-950/20 dark:text-red-200 dark:hover:bg-red-900/40"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className={`text-xs font-bold uppercase tracking-wider mb-1 font-bold ${!isCameraActive || !baselineUrl ? "text-red-300 dark:text-red-400" : "text-white dark:text-red-400"}`}>
                        Trigger Fired
                      </h4>
                      <p className={`text-[11px] leading-tight ${!isCameraActive || !baselineUrl ? "text-neutral-400 dark:text-gray-500" : "text-white/80 dark:text-text-secondary"}`}>
                        Click after firing a shot. Snaps the live camera feed and compares it against the "Before Fire" baseline.
                      </p>
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded mt-2 uppercase font-bold border ${
                      !isCameraActive || !baselineUrl
                        ? "bg-red-900/40 border-red-850 text-red-300 dark:bg-red-600 dark:border-none dark:text-white"
                        : "bg-white/15 border-white/20 text-white dark:bg-red-600 dark:hover:bg-red-500 dark:border-none"
                    }`}>
                      Trigger Fired
                    </span>
                  </button>

                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Desktop View Layout - Right Column (col-span-5 - 42% width) */}
      <div className="hidden xl:flex xl:col-span-5 flex-col gap-6">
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
                ({activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Shooters"})
              </span>
            </button>
            <div className="flex items-center gap-2 md:gap-3 self-end sm:self-auto">
              {userRole === "instructor" && activeShooterCandidate && (
                <button
                  onClick={() => setActiveShooterCandidate(null)}
                  className="px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-mono font-bold rounded border border-emerald-500/20 shadow-md active:scale-95 transition uppercase cursor-pointer"
                >
                  ← Exit View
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
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3 bg-surface-secondary border border-border-custom rounded-xl p-3 font-mono text-[11px] md:text-[11px] w-full shadow-lg animate-fade-in mt-2">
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
            </div>
          )}
        </div>

        <OverviewCards isMonitoringShooter={userRole === "instructor" && activeShooterCandidate !== null} selectedShooter={activeShooterCandidate} />

        {/* Session Details Container */}
        <div className="glass-panel p-6 flex flex-col flex-1 h-fit">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center w-full mb-4 border-b border-white/5 pb-3 gap-3">
            <div className="leading-tight">
              <h3 className="text-sm font-bold tracking-wider uppercase text-white">Session Details</h3>
              <p className="text-[11px] text-gray-500 font-mono mt-0.5">Confirmed Shots, Candidates, Statistical metrics</p>
            </div>
            <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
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
              {userRole !== "shooter" && (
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
              )}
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
            {sessionDetailsTab === "shots" && <ShotTable forceMode="shots" selectedShooter={activeShooterCandidate} />}
            {sessionDetailsTab === "candidates" && <ShotTable forceMode="candidates" selectedShooter={activeShooterCandidate} />}
            {sessionDetailsTab === "stats" && <StatsPanel noBorder selectedShooter={activeShooterCandidate} />}
          </div>
        </div>
      </div>
    </>
  );
}
