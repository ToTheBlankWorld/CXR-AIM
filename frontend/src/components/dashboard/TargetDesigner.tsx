"use client";

import React, { useState, useRef } from "react";
import { X, Upload, Trash2, Square, Circle, Save, Plus } from "lucide-react";

const API = "http://localhost:8000/api/v1";

interface Region { id: number; name: string; value: number; x_min_mm: number; y_min_mm: number; x_max_mm: number; y_max_mm: number; }
interface Ring { value: number; outer_radius_mm: number; }

interface Props {
  onClose: () => void;
  onCreated: (targetId: string) => void;
}

export default function TargetDesigner({ onClose, onCreated }: Props) {
  const [name, setName] = useState("");
  const [widthMm, setWidthMm] = useState(210);
  const [heightMm, setHeightMm] = useState(296);
  const [mode, setMode] = useState<"rectangular" | "circular">("rectangular");
  const [previewB64, setPreviewB64] = useState<string | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [rings, setRings] = useState<Ring[]>([]);
  const [centerMm, setCenterMm] = useState({ x: 105, y: 148 });
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [dragCur, setDragCur] = useState<{ x: number; y: number } | null>(null);

  // Fit the drawing canvas into a 360px box preserving the target's aspect ratio.
  const MAX = 360;
  const ar = widthMm / heightMm;
  const dispW = ar >= 1 ? MAX : MAX * ar;
  const dispH = ar >= 1 ? MAX / ar : MAX;

  const toMm = (px: number, py: number) => ({ x: (px / dispW) * widthMm, y: (py / dispH) * heightMm });
  const toPx = (xmm: number, ymm: number) => ({ x: (xmm / widthMm) * dispW, y: (ymm / heightMm) * dispH });

  const onUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => setPreviewB64(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleDown = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { x, y } = toMm(e.clientX - rect.left, e.clientY - rect.top);
    dragStart.current = mode === "circular" ? { x: centerMm.x, y: centerMm.y } : { x, y };
    setDragCur({ x, y });
  };
  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragStart.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDragCur(toMm(e.clientX - rect.left, e.clientY - rect.top));
  };
  const handleUp = () => {
    if (dragStart.current && dragCur) {
      if (mode === "rectangular") {
        const x_min = Math.min(dragStart.current.x, dragCur.x);
        const x_max = Math.max(dragStart.current.x, dragCur.x);
        const y_min = Math.min(dragStart.current.y, dragCur.y);
        const y_max = Math.max(dragStart.current.y, dragCur.y);
        if (x_max - x_min > 4 && y_max - y_min > 4) {
          const nextId = regions.length ? Math.max(...regions.map((r) => r.id)) + 1 : 1;
          setRegions([...regions, {
            id: nextId, name: `Zone ${nextId}`, value: nextId,
            x_min_mm: +x_min.toFixed(1), y_min_mm: +y_min.toFixed(1),
            x_max_mm: +x_max.toFixed(1), y_max_mm: +y_max.toFixed(1),
          }]);
          setSelectedZoneId(nextId);
        }
      } else {
        const d = Math.hypot(dragCur.x - centerMm.x, dragCur.y - centerMm.y);
        if (d > 2) {
          const nextVal = rings.length ? Math.min(...rings.map((r) => r.value)) - 1 : 10;
          const updated = [...rings, { value: Math.max(nextVal, 0), outer_radius_mm: +d.toFixed(2) }];
          updated.sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
          setRings(updated);
        }
      }
    }
    dragStart.current = null;
    setDragCur(null);
  };

  const updateRegion = (id: number, field: keyof Region, val: any) =>
    setRegions(regions.map((r) => (r.id === id ? { ...r, [field]: val } : r)));

  const save = async () => {
    if (!name.trim()) { setError("Target name is required."); return; }
    if (mode === "rectangular" && regions.length === 0) { setError("Draw at least one zone."); return; }
    if (mode === "circular" && rings.length === 0) { setError("Draw at least one ring."); return; }
    setSaving(true); setError(null);
    const payload = {
      name, width_mm: widthMm, height_mm: heightMm,
      bullet_compatibility: ["5.56", "7.62"],
      decimal_scoring_supported: mode === "circular",
      ring_spacing_mm: 2.5,
      bullseyes: mode === "circular" ? [{
        id: 1, center_x_mm: centerMm.x, center_y_mm: centerMm.y, scoring_rule: "inward",
        rings: rings.map((r) => ({ value: r.value, outer_radius_mm: r.outer_radius_mm })),
      }] : [],
      scoring_regions: mode === "rectangular" ? regions : [],
      preview_image_base64: previewB64,
    };
    try {
      const res = await fetch(`${API}/targets`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        onCreated(data.id);
        onClose();
      } else {
        const e = await res.json().catch(() => ({}));
        setError(e.detail || "Failed to save target.");
      }
    } catch {
      setError("Could not reach the backend.");
    } finally {
      setSaving(false);
    }
  };

  const previewRect = dragStart.current && dragCur && mode === "rectangular";
  const previewRingR = dragStart.current && dragCur && mode === "circular"
    ? Math.hypot(dragCur.x - centerMm.x, dragCur.y - centerMm.y) : 0;

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="glass-panel w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b border-white/10 pb-3 mb-4">
          <h3 className="text-sm font-bold tracking-wider uppercase">Target Designer</h3>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white"><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: settings + canvas */}
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-3">
                <label className="text-[11px] uppercase text-gray-500">Target Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My Figure-11"
                  className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-neon" />
              </div>
              <div>
                <label className="text-[11px] uppercase text-gray-500">Width (mm)</label>
                <input type="number" value={widthMm} onChange={(e) => setWidthMm(parseFloat(e.target.value) || 1)}
                  className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-neon" />
              </div>
              <div>
                <label className="text-[11px] uppercase text-gray-500">Height (mm)</label>
                <input type="number" value={heightMm} onChange={(e) => setHeightMm(parseFloat(e.target.value) || 1)}
                  className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-neon" />
              </div>
              <div>
                <label className="text-[11px] uppercase text-gray-500">Soft Copy</label>
                <label className="flex items-center justify-center gap-1 bg-[#030712] border border-white/10 rounded px-2 py-1.5 text-[11px] text-gray-300 cursor-pointer hover:border-neon">
                  <Upload className="w-3 h-3" /> Upload
                  <input type="file" accept="image/*" onChange={onUpload} className="hidden" />
                </label>
              </div>
            </div>

            {/* Mode toggle */}
            <div className="grid grid-cols-2 gap-2">
              {(["rectangular", "circular"] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold rounded border transition ${
                    mode === m ? "bg-neon/15 border-neon text-neon" : "bg-[#030712] border-white/10 text-gray-400 hover:border-white/30"}`}>
                  {m === "rectangular" ? <Square className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
                  {m === "rectangular" ? "Zones" : "Rings"}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-gray-500">
              {mode === "rectangular" ? "Click & drag on the sheet to draw scoring zones." : "Drag the green dot to set center; drag outward to add rings."}
            </p>

            {/* Drawing canvas */}
            <div className="flex justify-center bg-black/40 border border-white/10 rounded p-2">
              <div className="relative" style={{ width: dispW, height: dispH }}>
                {previewB64
                  ? <img src={previewB64} alt="soft copy" className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none rounded" />
                  : <div className="absolute inset-0 bg-white rounded" />}
                <svg className="absolute inset-0 cursor-crosshair" width={dispW} height={dispH}
                  onMouseDown={handleDown} onMouseMove={handleMove} onMouseUp={handleUp}
                  onMouseLeave={() => { dragStart.current = null; setDragCur(null); }}>
                  {mode === "rectangular" && regions.map((r) => {
                    const p1 = toPx(r.x_min_mm, r.y_min_mm), p2 = toPx(r.x_max_mm, r.y_max_mm);
                    const sel = selectedZoneId === r.id;
                    return (
                      <g key={r.id} onClick={() => setSelectedZoneId(r.id)}>
                        <rect x={p1.x} y={p1.y} width={p2.x - p1.x} height={p2.y - p1.y}
                          fill={sel ? "rgba(16,185,129,0.15)" : "none"} stroke={sel ? "#10b981" : "rgba(56,189,248,0.8)"} strokeWidth={sel ? 2 : 1.4} />
                        <text x={(p1.x + p2.x) / 2} y={(p1.y + p2.y) / 2} fill="#38bdf8" fontSize="11" fontWeight="bold" textAnchor="middle" dominantBaseline="middle">{r.value}</text>
                      </g>
                    );
                  })}
                  {previewRect && (() => {
                    const a = toPx(dragStart.current!.x, dragStart.current!.y), b = toPx(dragCur!.x, dragCur!.y);
                    return <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeDasharray="4 3" strokeWidth={1.4} />;
                  })()}
                  {mode === "circular" && (<>
                    {rings.map((ring, i) => {
                      const c = toPx(centerMm.x, centerMm.y); const rpx = (ring.outer_radius_mm / widthMm) * dispW;
                      return <circle key={i} cx={c.x} cy={c.y} r={rpx} fill="none" stroke="rgba(56,189,248,0.6)" strokeWidth={1.4} />;
                    })}
                    {previewRingR > 0 && (() => { const c = toPx(centerMm.x, centerMm.y); return <circle cx={c.x} cy={c.y} r={(previewRingR / widthMm) * dispW} fill="none" stroke="#10b981" strokeDasharray="4 3" strokeWidth={1.4} />; })()}
                    {(() => { const c = toPx(centerMm.x, centerMm.y); return <circle cx={c.x} cy={c.y} r={5} fill="#10b981" />; })()}
                  </>)}
                </svg>
              </div>
            </div>
          </div>

          {/* Right: zone/ring list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-[11px] font-bold text-neon uppercase tracking-wider">{mode === "rectangular" ? "Zones" : "Rings"} ({mode === "rectangular" ? regions.length : rings.length})</h4>
              {mode === "rectangular" && regions.length > 0 && <button onClick={() => { setRegions([]); setSelectedZoneId(null); }} className="text-[11px] text-red-400 hover:text-red-300">Clear all</button>}
              {mode === "circular" && rings.length > 0 && <button onClick={() => setRings([])} className="text-[11px] text-red-400 hover:text-red-300">Clear all</button>}
            </div>

            <div className="max-h-[300px] overflow-y-auto space-y-1.5 pr-1">
              {mode === "rectangular" && regions.map((r) => (
                <div key={r.id} className={`flex items-center gap-2 p-2 rounded border text-[11px] ${selectedZoneId === r.id ? "border-neon bg-neon/5" : "border-white/10 bg-white/2"}`}
                  onMouseEnter={() => setSelectedZoneId(r.id)}>
                  <input value={r.name} onChange={(e) => updateRegion(r.id, "name", e.target.value)}
                    className="flex-1 bg-transparent border-b border-white/10 text-gray-200 focus:outline-none focus:border-neon min-w-0" />
                  <span className="text-gray-500">val</span>
                  <input type="number" value={r.value} onChange={(e) => updateRegion(r.id, "value", parseInt(e.target.value) || 0)}
                    className="w-12 bg-[#030712] border border-white/10 rounded px-1 py-0.5 text-center text-white" />
                  <button onClick={() => setRegions(regions.filter((x) => x.id !== r.id))} className="text-red-400 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              {mode === "circular" && rings.map((ring, i) => (
                <div key={i} className="flex items-center gap-2 p-2 rounded border border-white/10 bg-white/2 text-[11px]">
                  <span className="text-gray-500">value</span>
                  <input type="number" value={ring.value} onChange={(e) => { const v = [...rings]; v[i] = { ...v[i], value: parseInt(e.target.value) || 0 }; setRings(v); }}
                    className="w-12 bg-[#030712] border border-white/10 rounded px-1 py-0.5 text-center text-white" />
                  <span className="text-gray-500">radius</span>
                  <input type="number" value={ring.outer_radius_mm} onChange={(e) => { const v = [...rings]; v[i] = { ...v[i], outer_radius_mm: parseFloat(e.target.value) || 0 }; v.sort((a, b) => b.outer_radius_mm - a.outer_radius_mm); setRings(v); }}
                    className="w-16 bg-[#030712] border border-white/10 rounded px-1 py-0.5 text-center text-white" />
                  <span className="text-gray-500">mm</span>
                  <button onClick={() => setRings(rings.filter((_, x) => x !== i))} className="text-red-400 hover:text-red-300 ml-auto"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              {((mode === "rectangular" && regions.length === 0) || (mode === "circular" && rings.length === 0)) && (
                <p className="text-[11px] text-gray-600 text-center py-6">Nothing drawn yet — draw on the sheet to the left.</p>
              )}
            </div>

            {error && <p className="text-[11px] text-red-400">{error}</p>}
            <button onClick={save} disabled={saving}
              className="w-full py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold rounded border border-emerald-500/20 disabled:opacity-50 flex items-center justify-center gap-2">
              <Save className="w-3.5 h-3.5" /> {saving ? "SAVING..." : "SAVE TARGET"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
