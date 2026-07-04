"use client";

import React, { useState, useEffect } from "react";
import { useStore, Shot } from "@/store/useStore";
import { getDeterministicMockShots } from "@/store/mockData";
import { BarChart2, Hash, Settings, Sliders, Target, Crosshair } from "lucide-react";

interface StatsPanelProps {
  noBorder?: boolean;
  selectedShooter?: any | null;
}

export default function StatsPanel({ noBorder, selectedShooter = null }: StatsPanelProps = {}) {
  const { shots, userRole, activeSession } = useStore();

  const getShooterShots = () => {
    if (!activeSession) return [];
    
    let targetShooter = null;
    if (userRole === "shooter") {
      targetShooter = selectedShooter || "shooter";
    } else if (userRole === "instructor") {
      targetShooter = selectedShooter;
    }
    
    // For instructor dashboard with no specific shooter selected, return all shots.
    // If no shots are present in the global store, combine the mock shots of all three roster shooters.
    if (userRole === "instructor" && !targetShooter) {
      if (shots.length > 0) return shots;
      const normalized = activeSession.unit_number || "12";
      const sA = getDeterministicMockShots(activeSession.id, `${normalized}-01`);
      const sB = getDeterministicMockShots(activeSession.id, `${normalized}-02`);
      const sC = getDeterministicMockShots(activeSession.id, `${normalized}-03`);
      return [...sA, ...sB, ...sC];
    }
    
    const actualShots = (() => {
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
    })();

    if (actualShots.length === 0 && (userRole === "shooter" || selectedShooter !== null)) {
      const shooterId = typeof targetShooter === "object" ? targetShooter.id : (targetShooter || "shooter-01");
      return getDeterministicMockShots(activeSession.id, shooterId);
    }
    return actualShots;
  };

  const currentShots = getShooterShots();
  const validShots = currentShots.filter((s) => s.is_valid);

  // Load custom point allocations from localStorage, or use defaults (10 points for ring 10, 9 for ring 9, etc.)
  const [pointAllocations, setPointAllocations] = useState<{ [key: number]: number }>({
    10: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2, 1: 1, 0: 0
  });
  const [scoreMultiplier, setScoreMultiplier] = useState<number>(1.0);
  const [showSettings, setShowSettings] = useState<boolean>(false);

  useEffect(() => {
    const savedAllocations = localStorage.getItem("pilss_point_allocations");
    const savedMultiplier = localStorage.getItem("pilss_score_multiplier");
    if (savedAllocations) {
      try {
        setPointAllocations(JSON.parse(savedAllocations));
      } catch (e) {
        console.error("Failed to parse saved allocations", e);
      }
    }
    if (savedMultiplier) {
      setScoreMultiplier(parseFloat(savedMultiplier) || 1.0);
    }
  }, []);

  const saveSettings = (allocs: typeof pointAllocations, mult: number) => {
    localStorage.setItem("pilss_point_allocations", JSON.stringify(allocs));
    localStorage.setItem("pilss_score_multiplier", mult.toString());
  };

  const handlePointChange = (ringValue: number, newVal: number) => {
    const updated = { ...pointAllocations, [ringValue]: newVal };
    setPointAllocations(updated);
    saveSettings(updated, scoreMultiplier);
  };

  const handleMultiplierChange = (newVal: number) => {
    setScoreMultiplier(newVal);
    saveSettings(pointAllocations, newVal);
  };

  // Helper to calculate the allocated points for a shot
  const getAllocatedPoints = (zoneScore: number | null | undefined): number => {
    if (zoneScore === null || zoneScore === undefined) return 0;
    const basePoints = pointAllocations[zoneScore] !== undefined ? pointAllocations[zoneScore] : zoneScore;
    return parseFloat((basePoints * scoreMultiplier).toFixed(2));
  };

  // Calculate Grouping (max distance between any two shots)
  const getGroupingDistanceMm = (): number => {
    if (validShots.length < 2) return 0;
    let maxDist = 0;
    for (let i = 0; i < validShots.length; i++) {
      for (let j = i + 1; j < validShots.length; j++) {
        const dx = (validShots[i].x_calibrated || 0) - (validShots[j].x_calibrated || 0);
        const dy = (validShots[i].y_calibrated || 0) - (validShots[j].y_calibrated || 0);
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > maxDist) {
          maxDist = dist;
        }
      }
    }
    return maxDist;
  };

  const groupingMm = getGroupingDistanceMm();
  const groupingInches = groupingMm / 25.4;

  // Round to 2-inch buckets (0-2, 2-4, 4-6, 6-8, 8-10)
  const getGroupingBucket = (inches: number): string => {
    if (validShots.length < 2) return "N/A (Requires >= 2 shots)";
    if (inches <= 2.0) return "0-2 inches";
    if (inches <= 4.0) return "2-4 inches";
    if (inches <= 6.0) return "4-6 inches";
    if (inches <= 8.0) return "6-8 inches";
    if (inches <= 10.0) return "8-10 inches";
    return ">10 inches";
  };

  const totalAllocatedPoints = validShots.reduce(
    (sum, s) => sum + getAllocatedPoints(s.score),
    0
  );
  return (
    <div className={noBorder ? "flex flex-col h-fit justify-between gap-4" : "glass-panel p-6 flex flex-col h-fit justify-between gap-4"}>
      <div className="flex flex-col flex-1 overflow-y-auto pr-1 scrollbar-thin space-y-3 max-h-[450px]">
        {/* Header */}
        <div className="flex justify-between items-center mb-1">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-neon" />
            <h3 className="text-base font-bold font-mono tracking-wider uppercase">Statistical Metrics</h3>
          </div>
          {userRole !== "shooter" && (
            <button
              onClick={() => setShowSettings(!showSettings)}
              className={`p-1.5 rounded-lg border transition ${
                showSettings 
                  ? "bg-neon/15 border-neon text-neon" 
                  : "bg-alternate border-divider-custom text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
              }`}
              title="Configure Point Allocations"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Configuration Section (Collapsible Settings) */}
        {showSettings ? (
          <div className="bg-background border border-divider-custom rounded-lg p-4 mb-1 space-y-3 max-h-[200px] overflow-y-auto scrollbar-thin">
            <div className="flex items-center gap-1.5 pb-2 border-b border-divider-custom">
              <Sliders className="w-3.5 h-3.5 text-neon" />
              <h4 className="text-xs font-mono font-bold text-text-primary uppercase">Point Allocations Settings</h4>
            </div>

            {/* Score Multiplier */}
            <div className="flex justify-between items-center">
              <label className="text-[10px] font-mono text-text-disabled uppercase">Multiplier</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={scoreMultiplier}
                onChange={(e) => handleMultiplierChange(parseFloat(e.target.value) || 1.0)}
                className="w-20 bg-surface-secondary border border-border-custom rounded px-2 py-1 text-xs font-mono text-text-primary text-center focus:outline-none focus:border-neon"
              />
            </div>

            {/* Custom ring weights */}
            <div className="space-y-2 pt-1">
              <p className="text-[9px] font-mono text-text-disabled uppercase tracking-wider">Configure Points Per Ring Application:</p>
              <div className="grid grid-cols-2 gap-2">
                {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((ring) => (
                  <div key={ring} className="flex justify-between items-center gap-1 bg-alternate p-1.5 rounded border border-white/2">
                    <span className="text-[10px] font-mono text-neon font-bold">Ring {ring}</span>
                    <input
                      type="number"
                      min="0"
                      value={pointAllocations[ring] !== undefined ? pointAllocations[ring] : ring}
                      onChange={(e) => handlePointChange(ring, parseInt(e.target.value) || 0)}
                      className="w-10 bg-surface-secondary border border-border-custom rounded py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Grouping Card */}
        <div className="bg-alternate border border-divider-custom p-4 rounded-lg flex flex-col gap-1.5 mb-1 font-mono">
          <div className="flex justify-between items-center">
            <span className="text-xs text-text-disabled flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-neon" />
              Grouping (Max Spread)
            </span>
            <span className="text-sm font-bold text-neon">
              {groupingMm > 0 ? `${groupingInches.toFixed(2)}"` : "N/A"}
            </span>
          </div>
          <div className="flex justify-between items-center text-[11px]">
            <span className="text-text-disabled">Max Bullet Distance:</span>
            <span className="text-text-disabled font-bold">{groupingMm.toFixed(1)} mm</span>
          </div>
          <div className="mt-1 pt-1.5 border-t border-divider-custom flex justify-between items-center text-xs">
            <span className="text-text-disabled font-bold">Grouping Category:</span>
            <span className="px-2 py-0.5 bg-neon/10 border border-neon/30 text-neon rounded font-bold text-[10px]">
              {getGroupingBucket(groupingInches)}
            </span>
          </div>
        </div>

        {/* Shots List (Application Score and Allocated Points) */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-[10px] font-mono uppercase tracking-wider text-text-disabled px-2">
            <span>Shot Number & Application</span>
            <span>Allocated Points</span>
          </div>
          {validShots.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center p-4 border border-dashed border-divider-custom rounded-lg">
              <Target className="w-8 h-8 text-text-secondary mb-1.5" />
              <p className="text-[10px] font-mono text-text-disabled">No shots recorded yet.</p>
            </div>
          ) : (
            validShots.map((shot, idx) => (
              <div
                key={shot.id}
                className="flex justify-between items-center bg-alternate border border-divider-custom px-3 py-2 rounded-lg font-mono text-xs hover:border-border-custom transition"
              >
                <div className="flex items-center gap-2">
                  <span className="text-text-disabled font-bold">#{shot.shot_number}</span>
                  <span className="text-text-primary bg-surface-secondary px-1.5 py-0.5 rounded border border-divider-custom">
                    Application {shot.score ?? "Out"}
                  </span>
                </div>
                <span className="font-bold text-success-val">
                  {getAllocatedPoints(shot.score)} pts
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Bottom Summary Panel */}
      <div className="border-t border-divider-custom pt-4 mt-1 bg-white/1 rounded-lg p-3 border border-divider-custom">
        <div className="flex justify-between items-center font-mono">
          <div className="leading-tight">
            <p className="text-[10px] text-text-disabled uppercase tracking-wider">Total Allocated Points</p>
            <p className="text-[9px] text-text-secondary mt-0.5">Custom configurations applied</p>
          </div>
          <span className="text-xl font-bold font-mono text-success-val">
            {totalAllocatedPoints.toFixed(1)} <span className="text-xs text-text-disabled">pts</span>
          </span>
        </div>
      </div>
    </div>
  );
}
