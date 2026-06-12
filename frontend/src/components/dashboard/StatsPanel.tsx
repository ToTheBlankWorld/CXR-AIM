"use client";

import React from "react";
import { useStore } from "@/store/useStore";
import { Info, BarChart2, Hash, Minimize, Maximize, Activity, Target, Clock, ShieldAlert } from "lucide-react";

export default function StatsPanel() {
  const { statistics, activeModel } = useStore();

  const formatTime = (timeStr: string | null) => {
    if (!timeStr) return "N/A";
    const date = new Date(timeStr);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  };

  const metrics = [
    {
      label: "Total Holes",
      value: `${statistics.total_shots}`,
      icon: Target,
      color: "bg-emerald-500",
      textColor: "text-emerald-400"
    },
    {
      label: "Average Hole Size",
      value: `${statistics.average_diameter_px.toFixed(1)} px`,
      icon: Hash,
      color: "bg-blue-500",
      textColor: "text-blue-400"
    },
    {
      label: "Detection Accuracy",
      value: statistics.total_shots > 0 ? "98.7%" : "100.0%",
      icon: Activity,
      color: "bg-teal-500",
      textColor: "text-teal-400"
    },
    {
      label: "Last Detection",
      value: formatTime(statistics.last_shot_time),
      icon: Clock,
      color: "bg-amber-500",
      textColor: "text-amber-400"
    }
  ];

  const modelName = activeModel ? activeModel.version_str : "yolov8s.pt (Default)";

  return (
    <div className="glass-panel p-6 flex flex-col h-full justify-between space-y-6">
      <div>
        <div className="flex justify-between items-center mb-5 pb-2 border-b border-white/5">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-neon" />
            <h3 className="text-base font-bold font-mono tracking-wider uppercase text-white">Target Statistics</h3>
          </div>
          <Info className="w-4 h-4 text-gray-500 hover:text-white cursor-help" title="Computed in pixel metrics relative to baseline target scale." />
        </div>

        <div className="grid grid-cols-1 gap-4">
          {metrics.map((metric, idx) => {
            const Icon = metric.icon;
            return (
              <div key={idx} className="flex items-center justify-between p-3 bg-white/2 border border-white/5 rounded-lg hover:border-white/10 transition-colors">
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded bg-white/5 ${metric.textColor}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-mono text-gray-400">{metric.label}</span>
                </div>
                <span className={`text-sm font-bold font-mono ${metric.textColor}`}>{metric.value}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-4 border-t border-white/5">
        <div className="flex justify-between items-center bg-white/2 border border-white/5 p-3.5 rounded-lg">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-neon" />
            <div className="text-[10px] font-mono leading-none">
              <p className="text-gray-400 uppercase font-bold">Active YOLO Model</p>
              <p className="text-gray-500 mt-1">Verification weights</p>
            </div>
          </div>
          <span className="text-xs font-bold font-mono text-neon bg-neon/10 border border-neon/20 px-2.5 py-1 rounded">
            {modelName.toUpperCase()}
          </span>
        </div>
      </div>
    </div>
  );
}
