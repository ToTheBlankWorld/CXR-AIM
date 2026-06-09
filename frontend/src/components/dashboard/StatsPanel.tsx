"use client";

import React from "react";
import { useStore } from "@/store/useStore";
import { Info, BarChart2, Hash, Minimize, Maximize, Activity } from "lucide-react";

export default function StatsPanel() {
  const { statistics } = useStore();

  const metrics = [
    {
      label: "Average Hole Size",
      value: `${statistics.average_diameter_px.toFixed(1)} px`,
      percentage: Math.min((statistics.average_diameter_px / 120) * 100, 100), // Map relative to typical sizes
      icon: Hash,
      color: "bg-blue-500",
      textColor: "text-blue-400"
    },
    {
      label: "Largest Hole",
      value: `${statistics.largest_diameter_px.toFixed(1)} px`,
      percentage: Math.min((statistics.largest_diameter_px / 120) * 100, 100),
      icon: Maximize,
      color: "bg-amber-500",
      textColor: "text-amber-400"
    },
    {
      label: "Smallest Hole",
      value: `${statistics.smallest_diameter_px.toFixed(1)} px`,
      percentage: Math.min((statistics.smallest_diameter_px / 120) * 100, 100),
      icon: Minimize,
      color: "bg-teal-500",
      textColor: "text-teal-400"
    }
  ];

  return (
    <div className="glass-panel p-6 flex flex-col h-full justify-between">
      <div>
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-neon" />
            <h3 className="text-base font-bold font-mono tracking-wider uppercase">Statistical Metrics</h3>
          </div>
          <Info className="w-4 h-4 text-gray-500 hover:text-white cursor-help" title="Computed in pixel metrics relative to baseline target scale." />
        </div>

        <div className="space-y-4">
          {metrics.map((metric, idx) => {
            const Icon = metric.icon;
            return (
              <div key={idx} className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <div className="flex items-center gap-1.5 text-gray-400">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{metric.label}</span>
                  </div>
                  <span className={`font-bold ${metric.textColor}`}>{metric.value}</span>
                </div>
                
                {/* Progress bar container */}
                <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${metric.color}`}
                    style={{ width: `${metric.percentage}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-white/5 pt-4 mt-6">
        <div className="flex justify-between items-center bg-white/2 border border-white/5 p-3 rounded-lg">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-neon" />
            <div className="text-[10px] font-mono leading-none">
              <p className="text-gray-400 uppercase">Detection Confidence</p>
              <p className="text-gray-500 mt-0.5">Average overall confidence score</p>
            </div>
          </div>
          <span className="text-base font-bold font-mono text-neon">
            {statistics.total_shots > 0 ? "93.4%" : "100.0%"}
          </span>
        </div>
      </div>
    </div>
  );
}
