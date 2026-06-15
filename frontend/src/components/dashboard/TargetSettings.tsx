"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/store/useStore";
import { Target, Crosshair, Check, Plus, ScanLine } from "lucide-react";
import TargetDesigner from "@/components/dashboard/TargetDesigner";

const API = "http://localhost:8000/api/v1";

// Common calibers (mm) for the selector
const CALIBERS = [
  { label: "4.5mm (.177 air)", value: 4.5 },
  { label: "5.56mm (.223)", value: 5.56 },
  { label: "7.62mm (.30)", value: 7.62 },
  { label: "9.0mm", value: 9.0 },
];

export default function TargetSettings() {
  const { activeSession, setActiveSession, targets, setTargets, setProjectedZones } = useStore();

  const [targetType, setTargetType] = useState<string>("figure_11");
  const [caliber, setCaliber] = useState<number>(5.56);
  const [isSaving, setIsSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [showDesigner, setShowDesigner] = useState(false);
  const [isAligning, setIsAligning] = useState(false);
  const [alignStatus, setAlignStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadTargets = () => {
    fetch(`${API}/targets`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setTargets(data))
      .catch(() => {});
  };

  // Load target catalogue once
  useEffect(() => {
    loadTargets();
  }, [setTargets]);

  // Sync local form with the active session
  useEffect(() => {
    if (activeSession) {
      if (activeSession.target_type) setTargetType(activeSession.target_type);
      if (activeSession.bullet_caliber) setCaliber(activeSession.bullet_caliber);
    }
  }, [activeSession?.id, activeSession?.target_type, activeSession?.bullet_caliber]);

  const refreshZones = async (sessionId: string) => {
    try {
      const r = await fetch(`${API}/sessions/${sessionId}/projected-zones`);
      if (r.ok) setProjectedZones(await r.json());
    } catch {
      /* non-fatal */
    }
  };

  // Load zones whenever the active session changes
  useEffect(() => {
    if (activeSession?.id) refreshZones(activeSession.id);
  }, [activeSession?.id]);

  const handleApply = async () => {
    if (!activeSession) return;
    setIsSaving(true);
    setAlignStatus(null);
    try {
      const res = await fetch(`${API}/sessions/${activeSession.id}/target`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: targetType, bullet_caliber: caliber }),
      });
      if (res.ok) {
        const updated = await res.json();
        setActiveSession(updated);
        await refreshZones(activeSession.id);
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 1800);
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Target Geometry Alignment: detect the printed zones and fit zones to the real target.
  const handleAlignZones = async () => {
    if (!activeSession) return;
    setIsAligning(true);
    setAlignStatus(null);
    try {
      const res = await fetch(`${API}/sessions/${activeSession.id}/detect-zones`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setAlignStatus({ ok: !!data.success, msg: data.message || "" });
        if (data.projected_zones) setProjectedZones(data.projected_zones);
        else await refreshZones(activeSession.id);
      } else {
        setAlignStatus({ ok: false, msg: data.detail || "Alignment failed." });
      }
    } catch {
      setAlignStatus({ ok: false, msg: "Could not reach the backend." });
    } finally {
      setIsAligning(false);
    }
  };

  const selected = targets.find((t) => t.id === targetType);

  return (
    <div className="glass-panel p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between border-b border-white/5 pb-3">
        <div className="flex items-center gap-2">
          <Target className="w-5 h-5 text-neon" />
          <h3 className="text-sm font-bold font-mono tracking-wider uppercase">Target & Scoring Settings</h3>
        </div>
        <button
          onClick={() => setShowDesigner(true)}
          className="flex items-center gap-1 px-2 py-1 rounded bg-white/5 border border-white/10 hover:border-neon text-[11px] text-gray-300 hover:text-neon transition"
          title="Create a new target by drawing zones"
        >
          <Plus className="w-3.5 h-3.5" /> NEW TARGET
        </button>
      </div>

      {/* Target template selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-mono uppercase text-gray-500">Target Template</label>
        <select
          value={targetType}
          onChange={(e) => setTargetType(e.target.value)}
          className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-neon"
        >
          {targets.length === 0 && <option value={targetType}>{targetType}</option>}
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.has_rings ? "rings" : "zones"} · {t.width_mm}×{t.height_mm}mm)
            </option>
          ))}
        </select>
      </div>

      {/* Caliber selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-mono uppercase text-gray-500">Bullet Caliber</label>
        <select
          value={caliber}
          onChange={(e) => setCaliber(parseFloat(e.target.value))}
          className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-neon"
        >
          {CALIBERS.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </div>

      {/* Selected target summary */}
      {selected && (
        <div className="text-[12px] font-mono text-gray-500 bg-white/2 border border-white/5 rounded p-2.5 space-y-1">
          <div className="flex justify-between"><span>Scoring</span><span className="text-gray-300">{selected.has_rings ? "Concentric rings" : "Rectangular zones"}</span></div>
          <div className="flex justify-between"><span>Decimal scoring</span><span className="text-gray-300">{selected.decimal_scoring_supported ? "Supported" : "No"}</span></div>
          <div className="flex justify-between"><span>Sheet size</span><span className="text-gray-300">{selected.width_mm}×{selected.height_mm} mm</span></div>
        </div>
      )}

      <button
        onClick={handleApply}
        disabled={isSaving || !activeSession}
        className="w-full py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-mono font-bold rounded border border-emerald-500/20 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {savedFlash ? (<><Check className="w-3.5 h-3.5" /> APPLIED</>) : isSaving ? "APPLYING..." : (<><Crosshair className="w-3.5 h-3.5" /> APPLY TARGET & SCORING</>)}
      </button>

      {/* Target Geometry Alignment (homography): fit zones to the real printed target */}
      <div className="pt-2 border-t border-white/5 space-y-2">
        <button
          onClick={handleAlignZones}
          disabled={isAligning || !activeSession}
          className="w-full py-2 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white text-xs font-mono font-bold rounded border border-sky-500/20 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          title="Detect the real printed zones and scale the overlay to fit them"
        >
          <ScanLine className="w-3.5 h-3.5" /> {isAligning ? "ALIGNING..." : "ALIGN ZONES TO REAL TARGET"}
        </button>
        {alignStatus && (
          <p className={`text-[11px] font-mono leading-tight ${alignStatus.ok ? "text-emerald-400" : "text-amber-400"}`}>
            {alignStatus.ok ? "✓ " : "⚠ "}{alignStatus.msg}
          </p>
        )}
        <p className="text-[10px] font-mono text-gray-600 leading-tight">
          Capture a baseline (Before Fire) first, then align so the scoring zones match the real print.
        </p>
      </div>

      {showDesigner && (
        <TargetDesigner
          onClose={() => setShowDesigner(false)}
          onCreated={(id) => { loadTargets(); setTargetType(id); }}
        />
      )}
    </div>
  );
}
