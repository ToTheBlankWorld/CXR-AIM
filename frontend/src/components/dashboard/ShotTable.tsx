"use client";

import React, { useState, useEffect } from "react";
import { useStore, Shot, Candidate } from "@/store/useStore";
import { getDeterministicMockShots } from "@/store/mockData";
import { Eye, EyeOff, HelpCircle, AlertTriangle } from "lucide-react";
import { notify } from "@/lib/notify";
import { submitShotValidity } from "@/lib/reviewActions";

interface ShotTableProps {
  forceMode?: "shots" | "candidates";
  selectedShooter?: any | null;
}

export default function ShotTable({ forceMode, selectedShooter = null }: ShotTableProps = {}) {
  const { 
    shots, 
    candidates, 
    selectedShotId, 
    setSelectedShotId, 
    setShots, 
    userRole,
    minCaliber,
    maxCaliber,
    minScore,
    minConfidence,
    searchQuery,
    setMinCaliber,
    setMaxCaliber,
    setMinScore,
    setMinConfidence,
    setSearchQuery,
    clearFilters,
    activeSession
  } = useStore();
  const [localSubTab, setLocalSubTab] = useState<"shots" | "candidates">("shots");
  // Per-shot pending guard for the validity toggle (Stage 4-A): while a
  // shot's PATCH is in flight its button is disabled and repeat clicks are
  // ignored, so a double-click cannot submit the request twice.
  const [pendingValidity, setPendingValidity] = useState<Record<string, boolean>>({});
  const activeSubTab = forceMode || localSubTab;
  const setActiveSubTab = (tab: "shots" | "candidates") => {
    if (!forceMode) {
      setLocalSubTab(tab);
    }
  };

  useEffect(() => {
    if (userRole === "shooter") {
      setLocalSubTab("shots");
    }
  }, [userRole]);

  const getShooterShots = () => {
    if (!activeSession) return [];
    
    let targetShooter = null;
    if (userRole === "shooter") {
      targetShooter = selectedShooter || "shooter";
    } else if (userRole === "instructor") {
      targetShooter = selectedShooter;
    }
    
    // For instructor dashboard with no specific shooter selected, return all shots.
    if (userRole === "instructor" && !targetShooter) {
      return shots;
    }
    
    const actualShots = (() => {
      if (targetShooter) {
        const shooterId = typeof targetShooter === "object" ? targetShooter.id : targetShooter;
        if (shots.some(s => s.shooter_id)) {
          return shots.filter(s => s.shooter_id === shooterId);
        }
        if (shooterId.endsWith("-01") || shooterId.endsWith("-A") || shooterId === "P001") {
          return shots.filter(s => s.shot_number % 3 === 1);
        } else if (shooterId.endsWith("-02") || shooterId.endsWith("-B") || shooterId === "P002") {
          return shots.filter(s => s.shot_number % 3 === 2);
        } else if (shooterId.endsWith("-03") || shooterId.endsWith("-C") || shooterId === "P003") {
          return shots.filter(s => s.shot_number % 3 === 0);
        }
      }
      return shots;
    })();

    return actualShots;
  };

  const currentShots = getShooterShots();

  const filteredShots = currentShots.filter((shot) => {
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

  const filteredCandidates = (candidates || []).filter((candidate, idx) => {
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

  const handleRowHover = (id: string | null) => {
    setSelectedShotId(id);
  };

  const toggleShotValidity = async (shot: Shot, e: React.MouseEvent) => {
    e.stopPropagation();
    if (pendingValidity[shot.id]) return;

    const nextValid = !shot.is_valid;
    // Optimistic flip, but only as a preview: if the PATCH fails the row
    // is reverted to the last server-confirmed value and the failure is
    // surfaced (Stage 4-A — no silent optimistic success).
    setPendingValidity((prev) => ({ ...prev, [shot.id]: true }));
    setShots(
      useStore.getState().shots.map((s) =>
        s.id === shot.id ? { ...s, is_valid: nextValid } : s
      )
    );

    try {
      const outcome = await submitShotValidity(shot.id, nextValid);
      if (outcome.ok) {
        notify.success(
          nextValid ? `Shot #${shot.shot_number} included` : `Shot #${shot.shot_number} excluded`,
          nextValid
            ? "The shot is counted again and removed from the review queue."
            : "The shot is excluded and now appears in the review queue."
        );
      } else {
        setShots(
          useStore.getState().shots.map((s) =>
            s.id === shot.id ? { ...s, is_valid: shot.is_valid } : s
          )
        );
        notify.error(
          `Shot #${shot.shot_number} validity was not changed`,
          outcome.status === null
            ? "The workstation could not be reached (network error)."
            : `The server rejected the change (HTTP ${outcome.status}).`
        );
      }
    } finally {
      setPendingValidity((prev) => {
        const next = { ...prev };
        delete next[shot.id];
        return next;
      });
    }
  };

  const formatTime = (timeStr: string) => {
    const d = new Date(timeStr);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  };

  const getBoundaryBadge = (status: string | null | undefined) => {
    if (!status) return <span className="text-text-secondary">-</span>;
    switch (status) {
      case "certain":
        return <span className="px-1.5 py-0.5 rounded text-[11px] bg-success-val/15 text-success-val border border-emerald-500/20 font-bold uppercase tracking-wider">Certain</span>;
      case "probable":
        return <span className="px-1.5 py-0.5 rounded text-[11px] bg-info-val/15 text-info-val border border-blue-500/20 font-bold uppercase tracking-wider">Probable</span>;
      case "review_required":
        return <span className="px-1.5 py-0.5 rounded text-[11px] bg-warning-val/15 text-warning-val border border-amber-500/20 font-bold uppercase tracking-wider animate-pulse">Review</span>;
      default:
        return <span className="text-text-disabled">{status}</span>;
    }
  };

  return (
    <div className={forceMode ? "flex flex-col h-fit" : "glass-panel p-6 flex flex-col h-fit"}>
      {/* Sub-tab selection */}
      {!forceMode && (
        <div className="flex w-full border-b border-divider-custom mb-4 gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab("shots")}
            className={`pb-2 text-xs font-mono uppercase font-bold tracking-wider transition-all border-b-2 px-1 ${
              activeSubTab === "shots"
                ? "text-neon border-neon font-bold"
                : "text-text-disabled hover:text-text-secondary border-transparent"
            }`}
          >
            Confirmed Shots ({filteredShots.length}{filteredShots.length !== currentShots.length ? ` / ${currentShots.length}` : ""})
          </button>
          {userRole !== "shooter" && (
            <button
              type="button"
              onClick={() => setActiveSubTab("candidates")}
              className={`pb-2 text-xs font-mono uppercase font-bold tracking-wider transition-all border-b-2 px-1 ${
                activeSubTab === "candidates"
                  ? "text-neon border-neon font-bold"
                  : "text-text-disabled hover:text-text-secondary border-transparent"
              }`}
            >
              Candidates Detected ({filteredCandidates.length}{(candidates && filteredCandidates.length !== candidates.length) ? ` / ${candidates.length}` : ""})
            </button>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4 p-3 bg-alternate border border-divider-custom rounded-lg text-xs font-mono">
        <div className="space-y-1">
          <label className="text-[11px] uppercase text-text-disabled">Search Number</label>
          <input
            type="text"
            placeholder={activeSubTab === "shots" ? "e.g. 1 or #2" : "e.g. C1 or 2"}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:border-neon transition"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase text-text-disabled">Min Caliber (mm/px)</label>
          <input
            type="number"
            step="0.1"
            placeholder="Min size"
            value={minCaliber}
            onChange={(e) => setMinCaliber(e.target.value)}
            className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:border-neon transition"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase text-text-secondary font-mono">Max Caliber (mm/px)</label>
          <input
            type="number"
            step="0.1"
            placeholder="Max size"
            value={maxCaliber}
            onChange={(e) => setMaxCaliber(e.target.value)}
            className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:border-primary transition"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase text-text-secondary font-mono">
            {activeSubTab === "shots" ? "Min Score" : "Min Confidence (%)"}
          </label>
          <div className="flex gap-2 items-center">
            {activeSubTab === "shots" ? (
              <input
                type="number"
                min="0"
                max="10"
                step="1"
                placeholder="e.g. 8"
                value={minScore}
                onChange={(e) => setMinScore(e.target.value)}
                className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:border-primary transition"
              />
            ) : (
              <input
                type="number"
                min="0"
                max="100"
                step="5"
                placeholder="e.g. 50"
                value={minConfidence}
                onChange={(e) => setMinConfidence(e.target.value)}
                className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:border-primary transition"
              />
            )}
            {(minCaliber || maxCaliber || minScore || minConfidence || searchQuery) && (
              <button
                onClick={clearFilters}
                className="px-2.5 py-1 bg-error-val/15 border border-red-500/20 hover:bg-red-900/40 text-error-val rounded transition text-[11px] uppercase font-bold"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto max-h-[450px] pr-2 scrollbar-thin">
        {activeSubTab === "shots" ? (
          filteredShots.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 border border-dashed border-divider-custom rounded-lg text-center">
              <HelpCircle className="w-8 h-8 text-text-secondary mb-2" />
              <p className="text-xs text-text-disabled font-mono">
                {currentShots.length === 0 ? "No bullet holes detected yet" : "No shots match the active filters"}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto w-full scrollbar-thin">
              <table className="w-full text-left text-xs font-mono whitespace-nowrap">
                <thead>
                  <tr className="border-b border-divider-custom text-text-secondary uppercase text-[11px] pb-2 bg-surface-secondary/50">
                    <th className="py-2.5 px-2">Shot</th>
                    <th className="py-2.5 px-2">Position (mm)</th>
                    <th className="py-2.5 px-2">Caliber</th>
                    <th className="py-2.5 px-2">Score (Dec)</th>
                    <th className="py-2.5 px-2">Boundary</th>
                    <th className="py-2.5 px-2">Timestamp</th>
                    <th className="py-2.5 px-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredShots.map((shot) => {
                    const isSelected = shot.id === selectedShotId;
                    return (
                      <tr
                        key={shot.id}
                        onMouseEnter={() => handleRowHover(shot.id)}
                        onMouseLeave={() => handleRowHover(null)}
                        onClick={() => handleRowHover(shot.id)}
                        className={`border-b border-divider-custom cursor-pointer transition-colors ${
                          !shot.is_valid 
                            ? "opacity-45 hover:bg-alternate" 
                            : isSelected 
                              ? "bg-surface-secondary border-l-4 border-l-primary text-text-primary" 
                              : "hover:bg-alternate"
                        }`}
                      >
                        <td className="py-3 px-2 font-bold">
                          #{shot.shot_number}
                        </td>
                        <td className="py-3 px-2">
                          {shot.x_calibrated !== null && shot.x_calibrated !== undefined && shot.y_calibrated !== null && shot.y_calibrated !== undefined ? (
                            <span>{shot.x_calibrated.toFixed(1)}, {shot.y_calibrated.toFixed(1)}</span>
                          ) : (
                            <span className="text-text-disabled">Uncalibrated</span>
                          )}
                        </td>
                        <td className="py-3 px-2">
                          {shot.diameter_mm !== null && shot.diameter_mm !== undefined ? (
                            <span>{shot.diameter_mm.toFixed(1)} mm</span>
                          ) : (
                            <span>{shot.diameter_px.toFixed(0)} px</span>
                          )}
                        </td>
                        <td className="py-3 px-2 font-bold text-text-primary">
                          {shot.score !== null && shot.score !== undefined ? (
                            <span>{shot.score} <span className="text-[11px] font-normal text-text-disabled">({shot.decimal_score?.toFixed(1) || "0.0"})</span></span>
                          ) : (
                            <span className="text-text-disabled">-</span>
                          )}
                        </td>
                        <td className="py-3 px-2">
                          {getBoundaryBadge(shot.boundary_status)}
                        </td>
                        <td className="py-3 px-2 text-text-disabled">
                          {formatTime(shot.created_at)}
                        </td>
                        <td className="py-3 px-2 text-right">
                          {userRole === "shooter" ? (
                            // Stage 4-A: "mark for review" wrote only the
                            // boundary_status field, which the backend
                            // never persists (D4/C7 — the review-state
                            // model is a Stage 4-B decision). Presenting it
                            // as a working action would fake a success, so
                            // it stays visible but clearly unavailable.
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              className="p-1.5 rounded border border-border-custom text-text-disabled opacity-50 cursor-not-allowed"
                              title="Review flagging is unavailable until the backend stores review state (planned)."
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={(e) => toggleShotValidity(shot, e)}
                              disabled={Boolean(pendingValidity[shot.id])}
                              className={`p-1.5 rounded border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                shot.is_valid 
                                  ? "border-emerald-500/10 text-success-val hover:bg-emerald-400/10" 
                                  : "border-red-500/10 text-error-val hover:bg-red-400/10"
                              }`}
                              title={shot.is_valid ? "Exclude Shot" : "Include Shot"}
                            >
                              {shot.is_valid ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          filteredCandidates.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 border border-dashed border-divider-custom rounded-lg text-center">
              <HelpCircle className="w-8 h-8 text-text-secondary mb-2" />
              <p className="text-xs text-text-disabled font-mono">
                {!candidates || candidates.length === 0 ? "No candidate proposals detected yet" : "No candidates match the active filters"}
              </p>
              {!candidates || candidates.length === 0 ? (
                <p className="text-[11px] text-text-secondary font-mono mt-1 max-w-[200px]">
                  Run target detection/fire capture to view intermediate CV proposal metrics.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto w-full scrollbar-thin">
              <table className="w-full text-left text-xs font-mono whitespace-nowrap">
                <thead>
                  <tr className="border-b border-divider-custom text-text-disabled uppercase text-[11px] pb-2">
                    <th className="py-2 px-1">Candidate</th>
                    <th className="py-2 px-2">Raw Pos (px)</th>
                    <th className="py-2 px-2">Size (px)</th>
                    <th className="py-2 px-2">CV Conf</th>
                    <th className="py-2 px-2">Verifier</th>
                    <th className="py-2 px-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCandidates.map((candidate, idx) => {
                    return (
                      <tr
                        key={idx}
                        className={`border-b border-divider-custom transition-colors hover:bg-alternate`}
                      >
                        <td className="py-3 px-1 font-bold text-text-disabled">
                          #C{idx + 1}
                        </td>
                        <td className="py-3 px-2 text-text-secondary">
                          {candidate.x_raw.toFixed(1)}, {candidate.y_raw.toFixed(1)}
                        </td>
                        <td className="py-3 px-2 text-text-secondary">
                          {candidate.diameter_px.toFixed(1)} px
                        </td>
                        <td className="py-3 px-2 font-bold text-text-primary">
                          {(candidate.confidence * 100).toFixed(0)}%
                        </td>
                        <td className="py-3 px-2 text-text-disabled">
                          <span className="font-mono bg-surface-secondary px-1.5 py-0.5 rounded border border-border-custom text-[11px]">
                            {candidate.verification_method}
                          </span>
                        </td>
                        <td className="py-3 px-2 text-right">
                          {candidate.is_verified ? (
                            <span className="px-1.5 py-0.5 rounded text-[11px] bg-success-val/15 text-success-val border border-emerald-500/20 font-bold uppercase tracking-wider">
                              Confirmed
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[11px] bg-error-val/15 text-error-val border border-red-500/20 font-bold uppercase tracking-wider">
                              Rejected
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </div>
  );
}
