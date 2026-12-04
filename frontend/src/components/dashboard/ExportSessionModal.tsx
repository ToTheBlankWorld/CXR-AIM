"use client";

import React, { useState } from "react";
import { Download, FileSpreadsheet, FileCode, X, CheckCircle2 } from "lucide-react";
import { BACKEND_URL } from "@/config";

interface ExportSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSession: any | null;
  activeUnitShooters: any[];
  shots: any[];
}

export const ExportSessionModal: React.FC<ExportSessionModalProps> = ({
  isOpen,
  onClose,
  activeSession
}) => {
  const [exportType, setExportType] = useState<"military_csv" | "telemetry_csv" | "telemetry_json">("military_csv");
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  if (!isOpen || !activeSession) return null;

  const handleDownload = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      // Only a real backend export is downloaded. The previous
      // client-side CSV/JSON fallback fabricated lane/score/timestamps
      // for a failed request and then reported success — a dishonest
      // artifact is worse than a visible error (Stage 4-M).
      let res: Response;
      if (exportType === "military_csv") {
        res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/export-csv`, { credentials: "include" });
      } else if (exportType === "telemetry_csv") {
        res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/export-telemetry?format=csv`, { credentials: "include" });
      } else {
        res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/export-telemetry?format=json`, { credentials: "include" });
      }
      if (!res.ok) {
        setExportError(
          `The workstation rejected the export (HTTP ${res.status}). Nothing was downloaded.`
        );
        return;
      }

      const safeName = activeSession.name.replace(/\s+/g, "_");
      let blob: Blob;
      let fileName: string;
      if (exportType === "military_csv") {
        blob = await res.blob();
        fileName = `Session_${safeName}_Official_Report.csv`;
      } else if (exportType === "telemetry_csv") {
        blob = await res.blob();
        fileName = `Session_${safeName}_Telemetry.csv`;
      } else {
        const data = await res.json();
        blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        fileName = `Session_${safeName}_Telemetry.json`;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onClose();
    } catch {
      setExportError("Could not reach the TARIS workstation. Nothing was downloaded.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-surface-secondary border border-white/10 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden text-text-primary font-sans">
        
        {/* Header */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between bg-white/2">
          <div className="flex items-center gap-2.5">
            <Download className="w-5 h-5 text-neon" />
            <div>
              <h3 className="text-base font-bold uppercase tracking-wider text-white">Export Session Analytics</h3>
              <p className="text-xs text-text-disabled font-mono">Select export format for {activeSession.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-text-disabled hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Selector Options */}
        <div className="p-5 space-y-3">
          
          {/* Option A: Military Qualification CSV */}
          <div
            onClick={() => setExportType("military_csv")}
            className={`p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-3.5 ${
              exportType === "military_csv"
                ? "bg-emerald-950/20 border-emerald-500/50 shadow-lg shadow-emerald-500/5"
                : "bg-surface/50 border-white/5 hover:border-white/20"
            }`}
          >
            <div className={`p-2 rounded-lg ${exportType === "military_csv" ? "bg-emerald-500/20 text-emerald-400" : "bg-white/5 text-text-disabled"}`}>
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono text-white">Official Military Qualification Report (.CSV)</span>
                {exportType === "military_csv" && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <p className="text-[11px] text-text-secondary mt-1 leading-snug">
                Formatted with official headers, Grouping, Application, Snap, Moving breakdown marks, and military grading for direct re-importing into TARIS.
              </p>
            </div>
          </div>

          {/* Option B: Telemetry CSV */}
          <div
            onClick={() => setExportType("telemetry_csv")}
            className={`p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-3.5 ${
              exportType === "telemetry_csv"
                ? "bg-blue-950/20 border-blue-500/50 shadow-lg shadow-blue-500/5"
                : "bg-surface/50 border-white/5 hover:border-white/20"
            }`}
          >
            <div className={`p-2 rounded-lg ${exportType === "telemetry_csv" ? "bg-blue-500/20 text-blue-400" : "bg-white/5 text-text-disabled"}`}>
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono text-white">Shot Telemetry & Coordinates (.CSV)</span>
                {exportType === "telemetry_csv" && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
              </div>
              <p className="text-[11px] text-text-secondary mt-1 leading-snug">
                Includes per-shot calibrated X/Y offsets (mm), radial distance, ring scores, timestamps, and shooter IDs for spreadsheet analytics.
              </p>
            </div>
          </div>

          {/* Option C: Telemetry JSON */}
          <div
            onClick={() => setExportType("telemetry_json")}
            className={`p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-3.5 ${
              exportType === "telemetry_json"
                ? "bg-purple-950/20 border-purple-500/50 shadow-lg shadow-purple-500/5"
                : "bg-surface/50 border-white/5 hover:border-white/20"
            }`}
          >
            <div className={`p-2 rounded-lg ${exportType === "telemetry_json" ? "bg-purple-500/20 text-purple-400" : "bg-white/5 text-text-disabled"}`}>
              <FileCode className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono text-white">Full Session Data Payload (.JSON)</span>
                {exportType === "telemetry_json" && <CheckCircle2 className="w-4 h-4 text-purple-400" />}
              </div>
              <p className="text-[11px] text-text-secondary mt-1 leading-snug">
                Raw JSON export containing full session metadata, unit personnel, lane assignments, and granular shot telemetry objects.
              </p>
            </div>
          </div>

        </div>

        {/* Export failure — nothing was downloaded (Stage 4-M) */}
        {exportError && (
          <div className="px-5 pb-4">
            <p
              role="alert"
              className="text-xs font-mono text-red-400 border border-red-500/30 bg-red-500/10 rounded-lg p-3"
            >
              {exportError}
            </p>
          </div>
        )}

        {/* Modal Actions */}
        <div className="p-4 border-t border-white/10 flex items-center justify-end gap-3 bg-white/2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-white/10 text-xs font-mono text-text-disabled hover:text-white hover:bg-white/5 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={isExporting}
            className="px-5 py-2 rounded-xl bg-neon text-black font-mono font-bold text-xs hover:bg-neon/90 transition flex items-center gap-1.5 cursor-pointer shadow-lg shadow-neon/10"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? "Exporting..." : "Download Export"}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
