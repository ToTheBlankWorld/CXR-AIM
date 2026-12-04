"use client";

import React, { useState } from "react";
import { X, Upload, FileText, CheckCircle, AlertCircle, Shield } from "lucide-react";
import { BACKEND_URL } from "@/config";

interface ImportCsvModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: (importedData: any) => void;
}

export const ImportCsvModal: React.FC<ImportCsvModalProps> = ({
  isOpen,
  onClose,
  onImportSuccess
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [previewMetadata, setPreviewMetadata] = useState<{
    name?: string;
    unit?: string;
    caliber?: string;
    targetType?: string;
    shootersCount?: number;
    shotsCount?: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".csv")) {
      setErrorMsg("Please select a valid .csv file");
      return;
    }

    setErrorMsg(null);
    setSelectedFile(file);

    // Read preview headers
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (!content) return;

      const meta: Record<string, string> = {};
      const dataLines: string[] = [];

      const lines = content.split(/\r?\n/);
      lines.forEach((line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("#")) {
          const parts = trimmed.substring(1).split(":", 2);
          if (parts.length === 2) {
            meta[parts[0].trim().toUpperCase()] = parts[1].trim();
          }
        } else if (trimmed) {
          dataLines.push(trimmed);
        }
      });

      const parseCsvLine = (lineStr: string): string[] => {
        const result: string[] = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < lineStr.length; i++) {
          const char = lineStr[i];
          if (char === '"') {
            inQuotes = !inQuotes;
          } else if (char === ',' && !inQuotes) {
            result.push(cur.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));
            cur = "";
          } else {
            cur += char;
          }
        }
        result.push(cur.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));
        return result;
      };

      let extractedUnit = meta["UNIT_NUMBER"] || "";
      let extractedDate = meta["SESSION_DATE"] || "";
      let shootersCount = 0;
      let totalDataRows = 0;
      const shootersSet = new Set<string>();

      if (dataLines.length > 0) {
        const headers = parseCsvLine(dataLines[0]).map(h => h.toLowerCase());
        const unitIdx = headers.findIndex(h => h === "unit");
        const dateIdx = headers.findIndex(h => h === "date");
        const nameIdx = headers.findIndex(h => h === "name" || h === "shooter name" || h.includes("shooter"));
        const rankGnoIdx = headers.findIndex(h => h.includes("rank") || h.includes("g.no") || h.includes("g. no"));

        for (let i = 1; i < dataLines.length; i++) {
          const rowCols = parseCsvLine(dataLines[i]);
          if (rowCols.length < 3) continue;

          totalDataRows++;

          if (!extractedUnit && unitIdx >= 0 && rowCols[unitIdx]) {
            extractedUnit = rowCols[unitIdx];
          }
          if (!extractedDate && dateIdx >= 0 && rowCols[dateIdx]) {
            extractedDate = rowCols[dateIdx];
          }

          let shooterIdentifier = "";
          if (nameIdx >= 0 && rowCols[nameIdx]) {
            shooterIdentifier = rowCols[nameIdx];
          } else if (rankGnoIdx >= 0 && rowCols[rankGnoIdx]) {
            shooterIdentifier = rowCols[rankGnoIdx];
          } else {
            shooterIdentifier = rowCols[0] || `Row_${i}`;
          }
          if (shooterIdentifier) shootersSet.add(shooterIdentifier);
        }
        shootersCount = shootersSet.size;
      }

      const sessionName = meta["SESSION_NAME"] || (extractedDate ? `Firing Session - ${extractedDate}` : file.name.replace(".csv", "").replace(/_/g, " "));
      // No invented unit: when the file carries none, the preview says so
      // ("Not specified") instead of presenting a made-up "Delta-3"
      // (Stage 4-M).
      const finalUnit = extractedUnit || undefined;

      setPreviewMetadata({
        name: sessionName,
        unit: finalUnit,
        caliber: meta["BULLET_CALIBER"] || "5.56",
        targetType: meta["TARGET_TYPE"] || "figure_eleven",
        shootersCount: shootersCount || totalDataRows || 0,
        shotsCount: totalDataRows || 0
      });
    };
    reader.readAsText(file);
  };

  const handleUploadSubmit = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/import-csv`, {
        credentials: "include",
        method: "POST",
        body: formData
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || "Failed to import CSV session");
      }

      const data = await res.json();
      onImportSuccess(data);
      onClose();
    } catch (err: any) {
      console.error("CSV Import error:", err);
      setErrorMsg(err.message || "Import failed. Please check file format.");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-lg bg-surface border border-border-custom rounded-xl shadow-2xl overflow-hidden font-sans text-text-primary">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-custom bg-surface-secondary">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg uppercase tracking-wide">
              Import Session CSV
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-border-custom/30 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 flex flex-col gap-4">
          <p className="text-xs font-sans text-text-muted">
            Upload a standardized firing session <code className="font-mono text-primary font-bold">.csv</code> file to import session telemetry, assigned shooters, and shot coordinates into the system.
          </p>

          {/* File Dropzone */}
          <div className="relative border-2 border-dashed border-border-custom hover:border-primary/60 bg-surface-secondary/40 rounded-xl p-6 flex flex-col items-center justify-center text-center transition cursor-pointer">
            <input
              type="file"
              accept=".csv"
              onChange={handleFileChange}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
            />

            <Upload className="w-10 h-10 text-primary/70 mb-2" />

            {selectedFile ? (
              <div className="flex items-center gap-2 font-mono text-xs text-primary font-bold">
                <FileText className="w-4 h-4" />
                <span className="truncate max-w-[280px]">{selectedFile.name}</span>
              </div>
            ) : (
              <>
                <span className="text-xs font-mono font-bold text-text-primary mb-1">
                  Click or drag .csv file here
                </span>
                <span className="text-[11px] font-mono text-text-muted">
                  Supports standard Session Export format v1.0
                </span>
              </>
            )}
          </div>

          {/* Error Message */}
          {errorMsg && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-xs font-mono text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Metadata Preview Card */}
          {previewMetadata && (
            <div className="bg-surface-secondary border border-border-custom rounded-lg p-4 flex flex-col gap-2 font-mono text-xs">
              <div className="flex items-center gap-1.5 text-emerald-600 font-bold mb-1">
                <CheckCircle className="w-4 h-4" />
                <span className="uppercase text-[11px] tracking-wider">CSV File Parsed Successfully</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-text-muted pt-1 border-t border-border-custom/40">
                <div>
                  <span className="block text-[11px] uppercase tracking-wider">Session Name</span>
                  <span className="text-text-primary font-bold truncate block">{previewMetadata.name}</span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider">Unit Number</span>
                  <span className="text-text-primary font-bold">{previewMetadata.unit || "Not specified"}</span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider">Shooters</span>
                  <span className="text-text-primary font-bold">{previewMetadata.shootersCount} assigned</span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider">Shot Rows</span>
                  <span className="text-text-primary font-bold">{previewMetadata.shotsCount} shots</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex justify-end items-center gap-3 px-6 py-4 border-t border-border-custom bg-surface-secondary">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono font-bold text-text-secondary hover:bg-border-custom/30 transition"
          >
            Cancel
          </button>
          <button
            onClick={handleUploadSubmit}
            disabled={!selectedFile || isUploading}
            className={`px-5 py-2 rounded-lg text-xs font-mono font-bold text-white transition shadow-sm ${
              !selectedFile || isUploading
                ? "bg-gray-400 cursor-not-allowed opacity-60"
                : "bg-primary hover:bg-primary/90 active:scale-95"
            }`}
          >
            {isUploading ? "IMPORTING..." : "IMPORT SESSION"}
          </button>
        </div>

      </div>
    </div>
  );
};
