"use client";

import React from "react";
import { useStore, Shot } from "@/store/useStore";
import { Eye, EyeOff, CheckCircle, HelpCircle } from "lucide-react";

export default function ShotTable() {
  const { shots, selectedShotId, setSelectedShotId, setShots } = useStore();

  const handleRowHover = (id: string | null) => {
    setSelectedShotId(id);
  };

  const toggleShotValidity = async (shot: Shot, e: React.MouseEvent) => {
    e.stopPropagation();
    
    // In a real application, call the backend: PATCH /shots/{id}/validity
    // Here we update Zustand store locally to simulate the toggle
    const updatedShots = shots.map((s) => 
      s.id === shot.id ? { ...s, is_valid: !s.is_valid } : s
    );
    setShots(updatedShots);
  };

  const formatTime = (timeStr: string) => {
    const d = new Date(timeStr);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  };

  return (
    <div className="glass-panel p-6 flex flex-col h-full">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-base font-bold font-mono tracking-wider uppercase">Shot History Table</h3>
        <span className="text-xs text-gray-400 font-mono">
          TOTAL RECORDED: {shots.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto max-h-[380px] pr-2">
        {shots.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 border border-dashed border-white/5 rounded-lg text-center">
            <HelpCircle className="w-8 h-8 text-gray-600 mb-2" />
            <p className="text-xs text-gray-500 font-mono">No bullet holes detected yet</p>
          </div>
        ) : (
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-white/5 text-gray-400 uppercase text-[12px] pb-2">
                <th className="py-2 px-1">Shot</th>
                <th className="py-2 px-2">Score</th>
                <th className="py-2 px-2">X Coord</th>
                <th className="py-2 px-2">Y Coord</th>
                <th className="py-2 px-2">Diameter</th>
                <th className="py-2 px-2">Confidence</th>
                <th className="py-2 px-2">Method</th>
                <th className="py-2 px-2">Timestamp</th>
                <th className="py-2 px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {shots.map((shot) => {
                const isSelected = shot.id === selectedShotId;
                return (
                  <tr
                    key={shot.id}
                    onMouseEnter={() => handleRowHover(shot.id)}
                    onMouseLeave={() => handleRowHover(null)}
                    onClick={() => handleRowHover(shot.id)}
                    className={`border-b border-white/5 cursor-pointer transition-colors ${
                      !shot.is_valid 
                        ? "opacity-45 hover:bg-white/2" 
                        : isSelected 
                          ? "bg-white/5 text-neon" 
                          : "hover:bg-white/3"
                    }`}
                  >
                    <td className="py-3 px-1 font-bold">
                      #{shot.shot_number}
                    </td>
                    <td className="py-3 px-2">
                      {shot.score !== null && shot.score !== undefined ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="text-sky-400 font-bold text-sm">
                            {shot.decimal_score !== null && shot.decimal_score !== undefined
                              ? shot.decimal_score.toFixed(1)
                              : shot.score}
                          </span>
                          {shot.boundary_status === "review_required" && (
                            <span title="Line-break — review recommended" className="text-amber-400 text-[11px]">⚠</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-gray-600">—</span>
                      )}
                    </td>
                    <td className="py-3 px-2">
                      {shot.x_raw.toFixed(1)}px
                    </td>
                    <td className="py-3 px-2">
                      {shot.y_raw.toFixed(1)}px
                    </td>
                    <td className="py-3 px-2">
                      {shot.diameter_px.toFixed(1)}px
                    </td>
                    <td className="py-3 px-2">
                      <div className="flex items-center gap-1.5">
                        <div className="w-1.5 h-1.5 rounded-full" style={{
                          backgroundColor: shot.confidence > 0.85 ? "#10b981" : shot.confidence > 0.7 ? "#f59e0b" : "#ef4444"
                        }} />
                        <span>{(shot.confidence * 100).toFixed(0)}%</span>
                      </div>
                    </td>
                    <td className="py-3 px-2">
                      {shot.detection_method ? (
                        <span className={`text-[11px] px-1.5 py-0.5 rounded border font-mono font-bold leading-none ${
                          shot.detection_method.includes("sahi")
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                            : shot.detection_method.includes("yolov8")
                              ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-400"
                              : "bg-gray-500/10 border-white/10 text-gray-400"
                        }`}>
                          {shot.detection_method.replace("opencv+", "").toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-gray-400 font-mono font-bold leading-none">
                          OPENCV
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-gray-400">
                      {formatTime(shot.created_at)}
                    </td>
                    <td className="py-3 px-2 text-right">
                      <button
                        onClick={(e) => toggleShotValidity(shot, e)}
                        className={`p-1.5 rounded border transition-colors ${
                          shot.is_valid 
                            ? "border-emerald-500/10 text-emerald-400 hover:bg-emerald-400/10" 
                            : "border-red-500/10 text-red-400 hover:bg-red-400/10"
                        }`}
                        title={shot.is_valid ? "Exclude Shot" : "Include Shot"}
                      >
                        {shot.is_valid ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
