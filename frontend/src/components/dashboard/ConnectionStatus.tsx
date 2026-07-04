"use client";

import React from "react";
import { useStore } from "@/store/useStore";
import { Activity, Camera, Cpu } from "lucide-react";

export default function ConnectionStatus() {
  const { wsStatus, activeSession, statistics, userRole } = useStore();

  const getStatusColor = (status: string) => {
    switch (status) {
      case "connected":
        return "text-success-val bg-emerald-400/10 border-emerald-500/20";
      case "connecting":
        return "text-warning-val bg-amber-400/10 border-amber-500/20 animate-pulse";
      default:
        return "text-error-val bg-red-400/10 border-red-500/20";
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Platform Status */}
      {userRole === "technician" && (
        <div className={`flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 border rounded-full text-xs font-mono transition-colors ${getStatusColor(wsStatus)}`}>
          <Activity className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">TELEMETRY: {wsStatus.toUpperCase()}</span>
        </div>
      )}

      {/* Camera Status */}
      <div className={`flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 border rounded-full text-xs font-mono transition-colors ${
        statistics.camera_status === "online" 
          ? "text-success-val bg-emerald-400/10 border-emerald-500/20" 
          : "text-error-val bg-red-400/10 border-red-500/20"
      }`}>
        <Camera className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">CAMERA: {statistics.camera_status.toUpperCase()}</span>
      </div> 
      {/* Session Mode */}
      {userRole === "technician" && (
        <div className={`flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 border rounded-full text-xs font-mono ${
          activeSession 
          ? "text-neon bg-success-val/5 border-emerald-500/10" 
          : "text-text-disabled bg-gray-500/5 border-gray-500/10"
        }`}>
          <Cpu className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">MODE: {activeSession ? "ACTIVE_DETECTION" : "IDLE"}</span>
        </div>
      )}
    </div>
  );
}
